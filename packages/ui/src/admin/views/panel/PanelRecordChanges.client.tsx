'use client';

import {
  useConfig,
  useDocumentEvents,
  useDocumentInfo,
  useForm,
  useFormProcessing,
  useLocale,
  useModal,
  useServerFunctions,
} from '@payloadcms/ui';
import type { Data, FormState } from 'payload';
import { deepCopyObjectSimpleWithoutReactComponents, formatAdminURL } from 'payload/shared';
import { useEffect, useRef } from 'react';

import { useRecordChanges } from '../records/useRecordChanges.js';

/** Docs loaded from a save elsewhere, which the panel doesn't announce as its own save. */
export const savedElsewhere = new WeakSet<object>();

const STALE_MODAL = 'document-stale-data';

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

function ownerPath(path: string): string {
  const segments = path.split('.');
  const row = segments.findIndex((segment, index) => index > 0 && /^\d+$/.test(segment));

  return row === -1 ? path : segments.slice(0, row).join('.');
}

const under = (path: string, owner: string) => path === owner || path.startsWith(`${owner}.`);

function savedAt(saved: Data | undefined, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (value, segment) =>
        value && typeof value === 'object'
          ? (value as Record<string, unknown>)[segment]
          : undefined,
      saved,
    );
}

const rowIds = (rows: unknown) =>
  Array.isArray(rows)
    ? rows.map((row) => (row && typeof row === 'object' && 'id' in row ? String(row.id) : ''))
    : [];

/**
 * The form state a save from elsewhere brings, minus every path that holds unsaved typing, so
 * those fields keep what the person typed. A change inside an array or blocks row keeps the
 * whole array, since its rows can't be matched to the saved ones field by field, and so do rows
 * moved, added or removed since `saved`, the record the form last loaded or saved.
 */
export function keepTyping(current: FormState, incoming: FormState, saved?: Data): FormState {
  const edited = Object.entries(current).flatMap(([path, field]) => {
    if ('initialValue' in field && !same(field.value, field.initialValue)) return [ownerPath(path)];
    if (!saved || !Array.isArray(field.rows)) return [];

    const held = savedAt(saved, path);

    return Array.isArray(held) && !same(rowIds(field.rows), rowIds(held)) ? [path] : [];
  });

  if (!edited.length) return incoming;

  return Object.fromEntries(
    Object.entries(incoming).filter(([path]) => !edited.some((owner) => under(path, owner))),
  );
}

const isNewer = (updatedAt: unknown, held: unknown) =>
  typeof updatedAt === 'string' &&
  (typeof held !== 'string' || Date.parse(updatedAt) > Date.parse(held));

/**
 * Inside the panel's form: when the record it shows is saved anywhere else, by an agent's tool,
 * another person or a job, loads it into the form. Fields the person hasn't edited take the saved
 * values, fields with unsaved typing keep it, and the live preview follows the form. Nothing else
 * shows. It reads the record through a query, so a record moved to the trash or deleted meanwhile
 * reads as nothing rather than a failed request. A save of the panel's own, or one already held, is skipped, and so is a load that lands
 * while the panel is saving: that save sends every field and wins. Payload's "document modified"
 * dialog never shows in the panel: when Payload finds the record changed, the panel loads it the
 * same way, which also catches a save the stream missed.
 */
export function PanelRecordChanges() {
  const { config } = useConfig();
  const { collectionSlug, data, docConfig, docPermissions, id, isStale, setData, setIsStale } =
    useDocumentInfo();

  const { closeModal, isModalOpen } = useModal();
  const { dispatchFields, getFields } = useForm();
  const processing = useFormProcessing();
  const locale = useLocale()?.code;
  const { reportUpdate } = useDocumentEvents();
  const { getFormState } = useServerFunctions();
  const record = id === undefined || id === null || id === '' ? undefined : String(id);
  const held = useRef({ data, processing, updatedAt: data?.updatedAt as unknown });
  const loads = useRef(0);
  const controller = useRef<AbortController>(undefined);

  held.current = { data, processing, updatedAt: data?.updatedAt };

  useEffect(() => () => controller.current?.abort(), []);

  const load = async () => {
    if (!collectionSlug || !record) return;

    const load = ++loads.current;

    controller.current?.abort();
    controller.current = new AbortController();

    const { signal } = controller.current;
    const params = new URLSearchParams({ depth: '0', limit: '1', 'where[id][equals]': record });

    if (docConfig && 'versions' in docConfig && docConfig.versions?.drafts) {
      params.set('draft', 'true');
    }

    if (config.localization && locale) params.set('locale', locale);

    try {
      const response = await fetch(
        formatAdminURL({
          apiRoute: config.routes.api,
          path: `/${collectionSlug}?${params}`,
        }),
        { credentials: 'include', signal },
      );

      if (!response.ok) return;

      const { docs } = (await response.json()) as { docs: (Data & { id: number | string })[] };
      const doc = docs[0];

      if (!doc || !isNewer(doc.updatedAt, held.current.updatedAt)) return;

      const { state } = await getFormState({
        id: record,
        collectionSlug,
        data: doc,
        docPermissions,
        docPreferences: { fields: {} },
        formState: deepCopyObjectSimpleWithoutReactComponents(getFields(), {
          excludeFiles: true,
        }),
        operation: 'update',
        renderAllFields: false,
        schemaPath: collectionSlug,
        signal,
        skipValidation: true,
      });

      if (!state || signal.aborted || load !== loads.current) return;
      if (held.current.processing || !isNewer(doc.updatedAt, held.current.updatedAt)) return;

      dispatchFields({
        type: 'MERGE_SERVER_STATE',
        acceptValues: true,
        serverState: keepTyping(getFields(), state, held.current.data),
      });

      setData(doc);
      savedElsewhere.add(doc);

      reportUpdate({
        id: record,
        doc,
        entitySlug: collectionSlug,
        operation: 'update',
        updatedAt: String(doc.updatedAt),
      });
    } catch {
      return;
    }
  };

  const loadRef = useRef(load);

  loadRef.current = load;

  useEffect(() => {
    if (!isStale) return;
    setIsStale(false);
    void loadRef.current();
  }, [isStale, setIsStale]);

  useEffect(() => {
    if (!isStale && isModalOpen(STALE_MODAL)) closeModal(STALE_MODAL);
  });

  useRecordChanges({
    collections: collectionSlug && record ? [collectionSlug] : [],
    onChange: ({ changes, resync }) => {
      const saved = changes.some(
        (change) =>
          change.operation === 'update' &&
          String(change.id) === record &&
          isNewer(change.updatedAt, held.current.updatedAt),
      );

      if (resync || saved) void load();
    },
  });

  return null;
}

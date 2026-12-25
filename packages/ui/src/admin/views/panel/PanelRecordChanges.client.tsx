'use client';

import {
  useConfig,
  useDocumentEvents,
  useDocumentInfo,
  useForm,
  useFormBackgroundProcessing,
  useFormProcessing,
  useLivePreviewContext,
  useLocale,
  useModal,
  useServerFunctions,
} from '@payloadcms/ui';
import type { Data, FormState } from 'payload';
import { deepCopyObjectSimpleWithoutReactComponents, formatAdminURL } from 'payload/shared';
import { useEffect, useRef, useState } from 'react';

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

const later = (a: string | true | undefined, b: string | true) =>
  a === true || b === true ? true : a === undefined || isNewer(b, a) ? b : a;

/**
 * Inside the panel's form: when the record it shows is saved anywhere else, by an agent's tool,
 * another person or a job, loads it into the form. Fields the person hasn't edited take the saved
 * values, fields with unsaved typing keep it, the live preview follows the form and its URL, and
 * the Draft or Changed tag follows the record's published state. Nothing else shows. It announces
 * the save only once the form holds it: Payload sends the preview the form's values at each
 * announcement, and the replaced values sent just before the new ones could show last. It reads the
 * record in the panel's locale with no fallback, through a query, so a record moved to the trash
 * or deleted meanwhile reads as nothing rather than a failed request. A change heard while the
 * panel is saving waits for that save to end, then loads only if it is newer than the save, so
 * the panel's own save is never read back; a load that lands while the panel is saving is dropped,
 * since that save sends every field and wins. Payload's "document modified" dialog never shows in
 * the panel: when Payload finds the record changed, the panel loads it the same way, which also
 * catches a save the stream missed. A load already under way covers that change, so it doesn't
 * start a second.
 */
export function PanelRecordChanges() {
  const { config } = useConfig();
  const {
    collectionSlug,
    data,
    docConfig,
    docPermissions,
    id,
    isStale,
    setData,
    setHasPublishedDoc,
    setIsStale,
    setUnpublishedVersionCount,
    unpublishedVersionCount,
  } = useDocumentInfo();

  const livePreview = useLivePreviewContext();

  const { closeModal, isModalOpen } = useModal();
  const { dispatchFields, getFields } = useForm();
  const processing = useFormProcessing();
  const backgroundProcessing = useFormBackgroundProcessing();
  const busy = processing || backgroundProcessing;
  const locale = useLocale()?.code;
  const { reportUpdate } = useDocumentEvents();
  const { getFormState } = useServerFunctions();
  const [loaded, setLoaded] = useState<Parameters<typeof reportUpdate>[0]>();
  const record = id === undefined || id === null || id === '' ? undefined : String(id);
  const drafts = Boolean(docConfig && 'versions' in docConfig && docConfig.versions?.drafts);
  const followURL = Boolean(
    livePreview?.isLivePreviewEnabled && livePreview.typeofLivePreviewURL === 'function',
  );

  const held = useRef({ busy, data, updatedAt: data?.updatedAt as unknown });
  const heardWhileBusy = useRef<string | true>(undefined);
  const loads = useRef(0);
  const loading = useRef(false);
  const controller = useRef<AbortController>(undefined);

  held.current = { busy, data, updatedAt: data?.updatedAt };

  useEffect(() => () => controller.current?.abort(), []);

  const load = async () => {
    if (!collectionSlug || !record) return;

    const load = ++loads.current;

    controller.current?.abort();
    controller.current = new AbortController();

    const { signal } = controller.current;

    const find = async (query: Record<string, string>) => {
      const params = new URLSearchParams({ depth: '0', limit: '1', ...query });

      if (config.localization && locale) params.set('locale', locale);
      params.set('fallback-locale', 'null');

      const response = await fetch(
        formatAdminURL({
          apiRoute: config.routes.api,
          path: `/${collectionSlug}?${params}`,
        }),
        { credentials: 'include', signal },
      );

      if (!response.ok) return undefined;

      const { docs } = (await response.json()) as { docs: (Data & { id: number | string })[] };

      return docs[0];
    };

    loading.current = true;

    try {
      const doc = await find({
        'where[id][equals]': record,
        ...(drafts ? { draft: 'true' } : {}),
      });

      if (!doc || !isNewer(doc.updatedAt, held.current.updatedAt)) return;

      const { livePreviewURL, previewURL, state } = await getFormState({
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
        returnLivePreviewURL: followURL,
        returnPreviewURL: Boolean(livePreview?.isPreviewEnabled),
        schemaPath: collectionSlug,
        signal,
        skipValidation: true,
      });

      if (!state || signal.aborted || load !== loads.current) return;
      if (held.current.busy || !isNewer(doc.updatedAt, held.current.updatedAt)) return;

      dispatchFields({
        type: 'MERGE_SERVER_STATE',
        acceptValues: true,
        serverState: keepTyping(getFields(), state, held.current.data),
      });

      setData(doc);
      savedElsewhere.add(doc);

      if (followURL && livePreviewURL) livePreview.setURL(livePreviewURL);
      if (livePreview?.isPreviewEnabled && previewURL) livePreview.setPreviewURL(previewURL);

      setLoaded({
        id: record,
        doc,
        entitySlug: collectionSlug,
        operation: 'update',
        updatedAt: String(doc.updatedAt),
      });

      if (!drafts || (doc._status !== 'published' && doc._status !== 'draft')) return;

      const published =
        doc._status === 'published'
          ? doc
          : await find({
              'select[updatedAt]': 'true',
              'where[and][0][id][equals]': record,
              'where[and][1][_status][equals]': 'published',
            });

      if (signal.aborted || load !== loads.current) return;

      setHasPublishedDoc(Boolean(published));

      setUnpublishedVersionCount(
        published && published !== doc ? Math.max(unpublishedVersionCount ?? 0, 1) : 0,
      );
    } catch {
      return;
    } finally {
      if (load === loads.current) loading.current = false;
    }
  };

  useEffect(() => {
    if (loaded) reportUpdate(loaded);
  }, [loaded, reportUpdate]);

  const loadRef = useRef(load);

  loadRef.current = load;

  useEffect(() => {
    if (!isStale) return;
    setIsStale(false);
    if (!loading.current) void loadRef.current();
  }, [isStale, setIsStale]);

  useEffect(() => {
    if (!isStale && isModalOpen(STALE_MODAL)) closeModal(STALE_MODAL);
  });

  useEffect(() => {
    const heard = heardWhileBusy.current;

    if (busy || heard === undefined) return;
    heardWhileBusy.current = undefined;
    if (heard === true || isNewer(heard, data?.updatedAt)) void loadRef.current();
  }, [busy, data?.updatedAt]);

  useRecordChanges({
    collections: collectionSlug && record ? [collectionSlug] : [],
    onChange: ({ changes, resync }) => {
      const saved = changes.find(
        (change) =>
          change.operation === 'update' &&
          String(change.id) === record &&
          isNewer(change.updatedAt, held.current.updatedAt),
      );

      if (!resync && !saved) return;

      if (held.current.busy) {
        heardWhileBusy.current = later(
          heardWhileBusy.current,
          resync ? true : String(saved?.updatedAt),
        );

        return;
      }

      void load();
    },
  });

  return null;
}

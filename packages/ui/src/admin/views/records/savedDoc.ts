'use client';

import { useConfig } from '@payloadcms/ui';
import type { ClientField, SelectIncludeType } from 'payload';
import { flattenTopLevelFields, formatAdminURL } from 'payload/shared';
import { useRef } from 'react';

import { isRecord } from '../../../lib/isRecord.js';
import type { CardRow as Doc } from '../cards/RecordCard.js';
import { appendQuery } from '../cells.js';
import { useRecordPanelEvents } from '../panel/recordPanelContext.client.js';

const RELATION_TYPES = new Set(['join', 'relationship', 'upload']);
const NESTED_TYPES = new Set(['array', 'blocks', 'group', 'tab']);

function ref(value: unknown): string | undefined {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (typeof value !== 'object') return undefined;
  if ('relationTo' in value && 'value' in value) {
    const target = ref(value.value);

    return target === undefined ? undefined : `${String(value.relationTo)}:${target}`;
  }

  if ('id' in value) return ref(value.id);

  return undefined;
}

function refs(value: unknown): string | undefined {
  const list = Array.isArray(value)
    ? value
    : value && typeof value === 'object' && 'docs' in value && Array.isArray(value.docs)
      ? value.docs
      : undefined;

  if (!list) return ref(value);

  const each = list.map(ref);

  return each.every((item) => item !== undefined) ? each.join(',') : undefined;
}

function pickSelected(value: unknown, select: SelectIncludeType[string] | undefined): unknown {
  if (!isRecord(value) || !isRecord(select)) return value;

  return Object.fromEntries(
    Object.entries(value).flatMap(([key, item]) =>
      select[key] ? [[key, pickSelected(item, select[key])]] : [],
    ),
  );
}

/**
 * The row a view shows after a save, from the saved doc, which Payload's save event carries at
 * depth 0. Relationships that still point at the same records keep the row's populated values, and
 * ones the doc leaves out, as a join after an update on a SQL database, keep the row's value.
 * `complete` is false when the row still needs a read for populated values: a relationship, or a
 * field holding one, changed, or there is no row to take populated values from. With `select`, the
 * fields the view's rows hold, a change to any other field needs no read.
 */
export function mergeSavedDoc({
  doc,
  fields,
  previous,
  select,
}: {
  doc: Doc;
  fields: ClientField[];
  previous: Record<string, unknown> | undefined;
  select?: SelectIncludeType;
}): { complete: boolean; row: Doc } {
  const row: Doc = { ...doc };
  let complete = true;

  for (const field of flattenTopLevelFields(fields) as ClientField[]) {
    if (!('name' in field)) continue;

    const { name } = field;
    const relation = RELATION_TYPES.has(field.type);

    if (!relation && !NESTED_TYPES.has(field.type)) continue;
    if (select && !select[name]) continue;

    if (!(name in doc)) {
      if (relation && previous && name in previous) row[name] = previous[name];

      continue;
    }

    const saved = pickSelected(doc[name], select?.[name]);
    const shown = pickSelected(previous?.[name], select?.[name]);

    if (JSON.stringify(saved) === JSON.stringify(shown)) continue;

    const target = previous && relation ? refs(saved) : undefined;

    if (target !== undefined && target === refs(shown)) row[name] = shown;
    else complete = false;
  }

  return { complete, row };
}

/**
 * Turns a saved doc from the record panel into the row a view shows. `apply` gets the merged row at
 * once, then, when it needs populated values, the record read once at depth 1 with the view's
 * `populate` and `select`, drafts included. A read is dropped when a later save of the same record came first.
 */
export function useSavedDoc({
  collectionSlug,
  populate,
  select,
}: {
  collectionSlug: string;
  populate?: unknown;
  select?: SelectIncludeType;
}): (
  doc: Doc,
  previous: Record<string, unknown> | undefined,
  apply: (row: Doc) => void,
) => Promise<void> {
  const { config, getEntityConfig } = useConfig();
  const collection = getEntityConfig({ collectionSlug });
  const saves = useRef(new Map<string, number>());

  return async (doc, previous, apply) => {
    const id = String(doc.id);
    const save = (saves.current.get(id) ?? 0) + 1;
    const { complete, row } = mergeSavedDoc({
      doc,
      fields: collection?.fields ?? [],
      previous,
      select,
    });

    saves.current.set(id, save);
    apply(row);

    if (complete) return;

    const params = new URLSearchParams({ depth: '1' });

    if (collection?.versions?.drafts) params.set('draft', 'true');
    appendQuery(params, 'populate', populate);
    appendQuery(params, 'select', select);

    const response = await fetch(
      formatAdminURL({
        apiRoute: config.routes.api,
        path: `/${collectionSlug}/${encodeURIComponent(id)}?${params}`,
      }),
      { credentials: 'include' },
    ).catch(() => undefined);

    const read = response?.ok ? ((await response.json()) as Doc) : undefined;

    if (read && saves.current.get(id) === save) apply(read);
  };
}

/**
 * Applies the record panel's saves and deletes to a calendar's or timeline's rows: a deleted
 * record leaves, a saved one is upserted from `useSavedDoc` through the view's `normalize`.
 */
export function usePanelSavedRows<T extends { id: string }>({
  collectionSlug,
  normalize,
  rows,
  setRows,
}: {
  collectionSlug: string;
  normalize: (doc: Doc) => T;
  rows: T[];
  setRows: (update: (rows: T[]) => T[]) => void;
}): void {
  const savedDoc = useSavedDoc({ collectionSlug });

  useRecordPanelEvents((event) => {
    if (event.type === 'closed') return;

    if (event.type === 'deleted') {
      setRows((current) => current.filter((item) => item.id !== String(event.id)));

      return;
    }

    const previous = rows.find((item) => item.id === String(event.doc.id));

    void savedDoc(event.doc, previous, (doc) => {
      const saved = normalize(doc);

      setRows((current) =>
        current.some((item) => item.id === saved.id)
          ? current.map((item) => (item.id === saved.id ? saved : item))
          : [...current, saved],
      );
    });
  });
}

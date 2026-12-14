'use client';

import { useConfig } from '@payloadcms/ui';
import type { ClientField } from 'payload';
import { flattenTopLevelFields, formatAdminURL } from 'payload/shared';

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

/**
 * The row a view shows after a save, from the saved doc, which Payload's save event carries at
 * depth 0. Relationships that still point at the same records keep the row's populated values.
 * Returns `undefined` when the doc can't stand in for a fetch: a relationship, or a field holding
 * one, changed, or there is no row to take populated values from.
 */
export function mergeSavedDoc({
  doc,
  fields,
  previous,
}: {
  doc: Doc;
  fields: ClientField[];
  previous: Record<string, unknown> | undefined;
}): Doc | undefined {
  const merged: Doc = { ...doc };

  for (const field of flattenTopLevelFields(fields) as ClientField[]) {
    if (!('name' in field) || !(field.name in doc)) continue;

    const { name } = field;
    const relation = RELATION_TYPES.has(field.type);

    if (!relation && !NESTED_TYPES.has(field.type)) continue;

    const saved = doc[name];
    const shown = previous?.[name];

    if (JSON.stringify(saved) === JSON.stringify(shown)) continue;
    if (!previous || !relation) return undefined;

    const target = refs(saved);

    if (target === undefined || target !== refs(shown)) return undefined;

    merged[name] = shown;
  }

  return merged;
}

/**
 * Turns a saved doc from the record panel into the row a view shows: merged into the row it had
 * when that is enough, else read once at depth 1 with the view's `populate`, drafts included.
 */
export function useSavedDoc({
  collectionSlug,
  populate,
}: {
  collectionSlug: string;
  populate?: unknown;
}): (doc: Doc, previous: Record<string, unknown> | undefined) => Promise<Doc> {
  const { config, getEntityConfig } = useConfig();
  const collection = getEntityConfig({ collectionSlug });

  return async (doc, previous) => {
    const merged = mergeSavedDoc({ doc, fields: collection?.fields ?? [], previous });

    if (merged) return merged;

    const params = new URLSearchParams({ depth: '1' });

    if (collection?.versions?.drafts) params.set('draft', 'true');
    appendQuery(params, 'populate', populate);

    const response = await fetch(
      formatAdminURL({
        apiRoute: config.routes.api,
        path: `/${collectionSlug}/${encodeURIComponent(String(doc.id))}?${params}`,
      }),
      { credentials: 'include' },
    ).catch(() => undefined);

    return response?.ok ? ((await response.json()) as Doc) : doc;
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

    void savedDoc(event.doc, previous).then((doc) => {
      const saved = normalize(doc);

      setRows((current) =>
        current.some((item) => item.id === saved.id)
          ? current.map((item) => (item.id === saved.id ? saved : item))
          : [...current, saved],
      );
    });
  });
}

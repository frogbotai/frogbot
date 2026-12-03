'use client';

import {
  RelationshipProvider as PayloadRelationshipProvider,
  useConfig,
  useDebounce,
  useListRelationships,
  useLocale,
  useTranslation,
} from '@payloadcms/ui';
import type { SelectType, TypeWithID } from 'payload';
import { appendUploadSelectFields, formatAdminURL } from 'payload/shared';
import * as qs from 'qs-esm';
import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useReducer,
  useRef,
} from 'react';

/** Related documents by collection and ID: `null` while requested, `false` when none came back. */
export type RelationshipDocuments = Record<string, Record<string, false | null | TypeWithID>>;

/** A related value to load. */
export type RelationshipRequest = { relationTo: string; value: number | string };

type RelationshipContext = {
  documents: RelationshipDocuments;
  getRelationships: (docs: RelationshipRequest[]) => void;
};

type Action =
  | { docs: RelationshipRequest[]; type: 'REQUEST' }
  | { docs: TypeWithID[]; idsToLoad: string[]; relationTo: string; type: 'ADD_LOADED' };

const Context = createContext<RelationshipContext | undefined>(undefined);

/**
 * Payload's list reducer, except that IDs are compared as strings: SQL adapters return numeric
 * `doc.id` while the requested IDs are object keys, so Payload's `indexOf` misses and marks the wrong
 * record missing.
 */
export function relationshipReducer(
  state: RelationshipDocuments,
  action: Action,
): RelationshipDocuments {
  const next = { ...state };

  if (action.type === 'REQUEST') {
    for (const { relationTo, value } of action.docs) {
      next[relationTo] = { ...next[relationTo], [String(value)]: null };
    }

    return next;
  }

  const loaded = { ...next[action.relationTo] };
  const missing = new Set(action.idsToLoad);

  for (const doc of action.docs) {
    missing.delete(String(doc.id));
    loaded[String(doc.id)] = doc;
  }

  for (const id of missing) loaded[id] = false;

  next[action.relationTo] = loaded;

  return next;
}

/**
 * Loads related documents for list, card and board cells in one request per collection, like
 * Payload's `RelationshipProvider`, which it also renders for cells that read Payload's context.
 */
export function RelationshipProvider({ children }: { children?: ReactNode }) {
  const [documents, dispatch] = useReducer(relationshipReducer, {});
  const debounced = useDebounce(documents, 100);
  const {
    config: {
      collections,
      routes: { api },
    },
  } = useConfig();

  const { i18n } = useTranslation();
  const locale = useLocale()?.code;
  const previousLocale = useRef(locale);

  useEffect(() => {
    const reloadAll = Boolean(locale) && previousLocale.current !== locale;
    previousLocale.current = locale;

    for (const [slug, docs] of Object.entries(debounced)) {
      const idsToLoad = Object.entries(docs)
        .filter(([, value]) => value === null || reloadAll)
        .map(([id]) => id);

      const collection = collections.find((entry) => entry.slug === slug);

      if (!idsToLoad.length || !collection) continue;

      const select: SelectType = { [collection.admin.useAsTitle ?? 'id']: true };

      if (collection.upload) appendUploadSelectFields({ collectionConfig: collection, select });

      const params = new URLSearchParams({ depth: '0', draft: 'true', limit: '250' });

      if (locale) params.append('locale', locale);
      params.append('where[id][in]', idsToLoad.join(','));

      void fetch(
        `${formatAdminURL({ apiRoute: api, path: `/${slug}` })}?${params.toString()}&${qs.stringify({ select })}`,
        { credentials: 'include', headers: { 'Accept-Language': i18n.language } },
      )
        .then(async (response) =>
          response.ok ? ((await response.json()) as { docs?: TypeWithID[] }).docs : [],
        )
        .catch(() => [])
        .then((loaded) => {
          if (loaded) dispatch({ docs: loaded, idsToLoad, relationTo: slug, type: 'ADD_LOADED' });
        });
    }
  }, [api, collections, debounced, i18n, locale]);

  const getRelationships = useCallback(
    (docs: RelationshipRequest[]) => dispatch({ docs, type: 'REQUEST' }),
    [],
  );

  return (
    <Context value={{ documents, getRelationships }}>
      <PayloadRelationshipProvider>{children}</PayloadRelationshipProvider>
    </Context>
  );
}

/** The nearest FrogBot relationship loader, or Payload's in tables Payload renders itself. */
export function useRelationshipDocuments(): RelationshipContext {
  const frogbot = use(Context);
  const payload = useListRelationships();

  return frogbot ?? payload;
}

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
export type RelatedValue = { relationTo: string; value: number | string };

type RelationshipContext = {
  documents: RelationshipDocuments;
  getRelationships: (docs: RelatedValue[]) => void;
};

type Action =
  | { docs: RelatedValue[]; type: 'REQUEST' }
  | { docs: TypeWithID[]; idsToLoad: string[]; relationTo: string; type: 'ADD_LOADED' };

const REQUEST_LIMIT = 250;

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
 * Loads related documents for list, card and board cells, 250 records of a collection per
 * request, like Payload's `RelationshipProvider`, which it also renders for cells that read Payload's
 * context.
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

      const url = formatAdminURL({ apiRoute: api, path: `/${slug}` });

      const load = (ids: string[]): Promise<TypeWithID[]> => {
        const params = new URLSearchParams({
          depth: '0',
          draft: 'true',
          limit: String(REQUEST_LIMIT),
        });

        if (locale) params.append('locale', locale);
        params.append('where[id][in]', ids.join(','));

        return fetch(`${url}?${params.toString()}&${qs.stringify({ select })}`, {
          credentials: 'include',
          headers: { 'Accept-Language': i18n.language },
        })
          .then(async (response) =>
            response.ok ? (((await response.json()) as { docs?: TypeWithID[] }).docs ?? []) : [],
          )
          .catch(() => []);
      };

      const batches = Array.from({ length: Math.ceil(idsToLoad.length / REQUEST_LIMIT) }, (_, i) =>
        load(idsToLoad.slice(i * REQUEST_LIMIT, (i + 1) * REQUEST_LIMIT)),
      );

      void Promise.all(batches).then((loaded) =>
        dispatch({ docs: loaded.flat(), idsToLoad, relationTo: slug, type: 'ADD_LOADED' }),
      );
    }
  }, [api, collections, debounced, i18n, locale]);

  const getRelationships = useCallback(
    (docs: RelatedValue[]) => dispatch({ docs, type: 'REQUEST' }),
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

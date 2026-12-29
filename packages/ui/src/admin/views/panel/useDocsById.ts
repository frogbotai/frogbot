'use client';

import { useConfig } from '@payloadcms/ui';
import { formatAdminURL } from 'payload/shared';
import * as qs from 'qs-esm';
import { useCallback, useEffect, useRef, useState } from 'react';

type Id = number | string;

/**
 * Records of one collection by id. Each id is read once, at depth 0; one that can't be read stays
 * missing. `add` puts in records the caller already has.
 */
export function useDocsById<T extends { id: Id }>(
  relationTo: string | undefined,
  ids: Id[],
): { add: (docs: T[]) => void; docs: Record<string, T> } {
  const { config } = useConfig();
  const [docs, setDocs] = useState<Record<string, T>>({});
  const requested = useRef(new Set<string>());
  const api = config.routes.api;
  const key = ids.join(',');

  const add = useCallback((added: T[]) => {
    for (const doc of added) requested.current.add(String(doc.id));

    setDocs((known) => ({
      ...known,
      ...Object.fromEntries(added.map((doc) => [String(doc.id), doc])),
    }));
  }, []);

  useEffect(() => {
    const missing = key ? key.split(',').filter((id) => !requested.current.has(id)) : [];

    if (!relationTo || !missing.length) return;

    for (const id of missing) requested.current.add(id);

    const query = qs.stringify(
      { depth: 0, limit: missing.length, where: { id: { in: missing } } },
      { addQueryPrefix: true },
    );

    void fetch(formatAdminURL({ apiRoute: api, path: `/${relationTo}${query}` }), {
      credentials: 'include',
    })
      .then((response) => (response.ok ? response.json() : undefined))
      .then((result?: { docs: T[] }) => {
        if (result?.docs.length) add(result.docs);
      })
      .catch(() => undefined);
  }, [add, api, key, relationTo]);

  return { add, docs };
}

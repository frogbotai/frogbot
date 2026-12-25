'use client';

import { useConfig } from '@frogbotai/ui/admin';
import { useEffect, useRef, useState } from 'react';

import type { MediaFile } from '../types.js';

/** How many more times a failed file lookup or image load is tried. */
export const MAX_LOAD_RETRIES = 2;
const RETRY_DELAY_MS = 500;

class LookupError extends Error {
  constructor(readonly retry: boolean) {
    super('Image unavailable');
  }
}

type Found = { url: string; type?: string };

async function lookupFile(path: string, signal?: AbortSignal): Promise<Found> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(path, { credentials: 'include', signal });

      if (!response.ok) throw new LookupError(response.status >= 500 || response.status === 429);

      const doc = (await response.json()) as { url?: unknown; mimeType?: unknown };

      if (typeof doc.url !== 'string') throw new LookupError(false);

      return { url: doc.url, ...(typeof doc.mimeType === 'string' ? { type: doc.mimeType } : {}) };
    } catch (error) {
      const retry = error instanceof LookupError ? error.retry : !signal?.aborted;

      if (!retry || attempt >= MAX_LOAD_RETRIES) throw error;

      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS * (attempt + 1)));
    }
  }
}

export type Named = Pick<MediaFile, 'collection' | 'id'>;

function useLookupFile(): (file: Named, signal?: AbortSignal) => Promise<Found> {
  const { config } = useConfig();

  return ({ collection, id }, signal) =>
    lookupFile(
      `${config.serverURL}${config.routes.api}/${encodeURIComponent(collection)}/${encodeURIComponent(String(id))}?depth=0`,
      signal,
    );
}

export function useLookup(): (file: Named, signal?: AbortSignal) => Promise<string> {
  const lookup = useLookupFile();

  return (file, signal) => lookup(file, signal).then(({ url }) => url);
}

/** A file's URL once found, and its media type where the record has one, such as `video/mp4`. */
export type Loaded = { key: string; url?: string; type?: string; failed?: boolean };

export function useFileURL({ collection, id }: Named): Loaded {
  const lookup = useLookupFile();
  const key = `${collection}/${id}`;
  const [loaded, setLoaded] = useState<Loaded>({ key });
  const lookupRef = useRef(lookup);

  useEffect(() => {
    lookupRef.current = lookup;
  });

  useEffect(() => {
    const controller = new AbortController();

    lookupRef.current({ collection, id }, controller.signal).then(
      (found) => setLoaded({ key, ...found }),
      () => {
        if (!controller.signal.aborted) setLoaded({ key, failed: true });
      },
    );

    return () => controller.abort();
  }, [collection, id, key]);

  return loaded.key === key ? loaded : { key };
}

export async function fileBlob(
  lookup: ReturnType<typeof useLookup>,
  file: MediaFile,
): Promise<Blob> {
  const response = await fetch(await lookup(file), { credentials: 'include' });

  if (!response.ok) throw new Error(`The file answered ${response.status}.`);

  return response.blob();
}

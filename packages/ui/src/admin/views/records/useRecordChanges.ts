'use client';

import { useConfig } from '@payloadcms/ui';
import type { ClientCollectionConfig } from 'payload';
import { useEffect, useRef } from 'react';

/** One record created, updated or deleted, as FrogBot's live stream sends it. */
export type RecordChange = {
  collection: string;
  id: number | string;
  operation: 'create' | 'delete' | 'update';
  /** The record's `updatedAt`; for a delete, when it was deleted. */
  updatedAt: string;
};

/** What a subscriber gets: the changes to its collections, or a resync after the stream was away. */
export type RecordChangesEvent = {
  changes: RecordChange[];
  /** True after the stream reconnects: changes sent while it was away are gone, so refetch. */
  resync: boolean;
};

export type UseRecordChangesProps = {
  /** The collections to hear about. Nothing subscribes while it is empty. */
  collections: string[];
  onChange: (event: RecordChangesEvent) => void;
};

/** The first wait before reconnecting a dropped stream; it doubles up to `RECONNECT_MAX`. */
export const RECONNECT_FIRST = 1000;
export const RECONNECT_MAX = 120_000;
/** How long a tab stays hidden before it closes its stream. */
export const HIDDEN_CLOSE = 60_000;

type Subscriber = { collections: Set<string>; onChange: (event: RecordChangesEvent) => void };

type Stream = {
  away: boolean;
  delay: number;
  hiddenTimer?: ReturnType<typeof setTimeout>;
  live?: EventSource;
  parked: boolean;
  retryTimer?: ReturnType<typeof setTimeout>;
  source?: EventSource;
  sources: Set<EventSource>;
  subscribers: Set<Subscriber>;
  url?: string;
  visibility?: () => void;
};

const streams = new Map<string, Stream>();

function streamURL(api: string, subscribers: Set<Subscriber>): string | undefined {
  const slugs = [...new Set([...subscribers].flatMap(({ collections }) => [...collections]))];

  if (!slugs.length) return undefined;

  return `${api}/frogbot/changes?collections=${slugs.sort().map(encodeURIComponent).join(',')}`;
}

function broadcast(stream: Stream, event: RecordChangesEvent): void {
  for (const subscriber of [...stream.subscribers]) {
    const changes = event.changes.filter(({ collection }) =>
      subscriber.collections.has(collection),
    );

    if (event.resync || changes.length) subscriber.onChange({ changes, resync: event.resync });
  }
}

function close(stream: Stream): void {
  stream.sources.forEach((source) => source.close());
  stream.sources.clear();
  stream.live = undefined;
  stream.source = undefined;
  stream.url = undefined;
}

function drop(stream: Stream, source: EventSource): void {
  source.close();
  stream.sources.delete(source);
  if (stream.live === source) stream.live = undefined;
}

function connect(api: string, stream: Stream): void {
  const url = streamURL(api, stream.subscribers);

  if (!url || stream.parked || url === stream.url) return;

  const source = new EventSource(url, { withCredentials: true });

  stream.source = source;
  stream.sources.add(source);
  stream.url = url;

  source.addEventListener('changes', (message) => {
    if (source !== (stream.live ?? stream.source)) return;

    const changes = JSON.parse((message as MessageEvent<string>).data) as RecordChange[];

    broadcast(stream, { changes, resync: false });
  });

  source.addEventListener('open', () => {
    if (source !== stream.source) {
      stream.live ??= source;

      return;
    }

    stream.sources.forEach((other) => {
      if (other !== source) drop(stream, other);
    });

    stream.live = source;
    stream.delay = RECONNECT_FIRST;

    if (!stream.away) return;

    stream.away = false;
    broadcast(stream, { changes: [], resync: true });
  });

  source.addEventListener('error', () => {
    if (source !== stream.source) {
      drop(stream, source);

      return;
    }

    close(stream);
    stream.away = true;
    clearTimeout(stream.retryTimer);
    stream.retryTimer = setTimeout(() => connect(api, stream), stream.delay);
    stream.delay = Math.min(stream.delay * 2, RECONNECT_MAX);
  });
}

function onVisibility(api: string, stream: Stream): () => void {
  return () => {
    clearTimeout(stream.hiddenTimer);

    if (document.visibilityState === 'hidden') {
      stream.hiddenTimer = setTimeout(() => {
        stream.parked = true;
        stream.away = true;
        clearTimeout(stream.retryTimer);
        close(stream);
      }, HIDDEN_CLOSE);

      return;
    }

    if (!stream.parked) return;

    stream.parked = false;
    stream.delay = RECONNECT_FIRST;
    connect(api, stream);
  };
}

function subscribe(api: string, subscriber: Subscriber): () => void {
  const stream: Stream = streams.get(api) ?? {
    away: false,
    delay: RECONNECT_FIRST,
    parked: false,
    sources: new Set(),
    subscribers: new Set(),
  };

  streams.set(api, stream);

  if (!stream.visibility) {
    stream.visibility = onVisibility(api, stream);
    document.addEventListener('visibilitychange', stream.visibility);
    if (document.visibilityState === 'hidden') stream.visibility();
  }

  stream.subscribers.add(subscriber);
  connect(api, stream);

  return () => {
    stream.subscribers.delete(subscriber);

    if (stream.subscribers.size) {
      connect(api, stream);

      return;
    }

    if (stream.visibility) document.removeEventListener('visibilitychange', stream.visibility);
    clearTimeout(stream.retryTimer);
    clearTimeout(stream.hiddenTimer);
    close(stream);
    streams.delete(api);
  };
}

function isLive(collectionConfig: ClientCollectionConfig | undefined): boolean {
  const frogbot = collectionConfig?.admin?.custom?.frogbot as { live?: boolean } | undefined;

  return frogbot?.live === true;
}

/**
 * Hears about records created, updated or deleted anywhere, by anyone, through FrogBot's live
 * stream at `GET <api>/frogbot/changes`. Every subscriber in a tab shares one `EventSource`; each
 * gets only its own collections, and a collection that publishes nothing, such as usage logs, is
 * skipped. A dropped stream reconnects with backoff (1 s doubling to 2 min) and then calls
 * `onChange` with `resync: true`, as does a tab that comes back after 60 s hidden, because changes
 * sent while it was away are gone. A change names the record, not its values: fetch the ids to see
 * them, with your own access. It reads the API route from the admin's config.
 */
export function useRecordChanges({ collections, onChange }: UseRecordChangesProps): void {
  const { config, getEntityConfig } = useConfig();
  const api = config.routes.api;
  const latest = useRef(onChange);
  const key = [...new Set(collections)]
    .filter((collectionSlug) => isLive(getEntityConfig({ collectionSlug })))
    .sort()
    .join(',');

  useEffect(() => {
    latest.current = onChange;
  });

  useEffect(() => {
    if (!key || typeof EventSource === 'undefined') return undefined;

    return subscribe(api, {
      collections: new Set(key.split(',')),
      onChange: (event) => latest.current(event),
    });
  }, [api, key]);
}

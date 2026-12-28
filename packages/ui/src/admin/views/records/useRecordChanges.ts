'use client';

import { useConfig } from '@payloadcms/ui';
import type { RecordChange } from 'frogbot';
import type { ClientCollectionConfig } from 'payload';
import { useEffect, useRef } from 'react';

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
/**
 * How long a tab stays hidden before it closes its stream. It closes sooner once a fourth other tab
 * is shown, since browsers allow six connections per site over HTTP/1.1.
 */
export const HIDDEN_CLOSE = 60_000;

const OTHER_TABS = 3;
const tabId = Math.random();

type Subscriber = { collections: Set<string>; onChange: (event: RecordChangesEvent) => void };

type Stream = {
  away: boolean;
  delay: number;
  hiddenTimer?: ReturnType<typeof setTimeout>;
  live?: EventSource;
  others: Set<number>;
  parked: boolean;
  retryAt?: number;
  retryTimer?: ReturnType<typeof setTimeout>;
  shown?: BroadcastChannel;
  source?: EventSource;
  sources: Set<EventSource>;
  subscribers: Set<Subscriber>;
  unlisten?: () => void;
  url?: string;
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

function retry(api: string, stream: Stream, wait: number): void {
  clearTimeout(stream.retryTimer);
  stream.retryAt = Date.now() + wait;
  stream.retryTimer = setTimeout(() => connect(api, stream), wait);
}

function retrySoon(api: string, stream: Stream): void {
  if (stream.parked) return;

  stream.delay = RECONNECT_FIRST;

  if (stream.source || !stream.retryAt) return;

  const wait = Math.random() * RECONNECT_FIRST;
  const left = stream.retryAt - Date.now();

  if (left <= 0 || left > wait) retry(api, stream, wait);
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
    retry(api, stream, stream.delay);
    stream.delay = Math.min(stream.delay * 2, RECONNECT_MAX);
  });
}

function park(stream: Stream): void {
  stream.parked = true;
  stream.away = true;
  clearTimeout(stream.hiddenTimer);
  clearTimeout(stream.retryTimer);
  close(stream);
}

function watchTabs(api: string, stream: Stream): BroadcastChannel {
  const shown = new BroadcastChannel(`frogbot-changes:${api}`);

  shown.onmessage = ({ data }: MessageEvent<number>) => {
    stream.others.add(data);

    if (document.visibilityState === 'hidden' && stream.others.size > OTHER_TABS) park(stream);
  };

  return shown;
}

function announce(stream: Stream): void {
  if (document.visibilityState === 'hidden') return;

  stream.shown?.postMessage(tabId);
}

function onVisibility(api: string, stream: Stream): () => void {
  return () => {
    clearTimeout(stream.hiddenTimer);
    stream.others.clear();
    announce(stream);

    if (document.visibilityState === 'hidden') {
      stream.hiddenTimer = setTimeout(() => park(stream), HIDDEN_CLOSE);

      return;
    }

    if (!stream.parked) {
      retrySoon(api, stream);

      return;
    }

    stream.parked = false;
    stream.delay = RECONNECT_FIRST;
    connect(api, stream);
  };
}

function listen(api: string, stream: Stream): () => void {
  const visibility = onVisibility(api, stream);
  const online = () => retrySoon(api, stream);

  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('online', online);

  return () => {
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('online', online);
  };
}

function subscribe(api: string, subscriber: Subscriber): () => void {
  const hidden = document.visibilityState === 'hidden';
  const stream: Stream = streams.get(api) ?? {
    away: hidden,
    delay: RECONNECT_FIRST,
    others: new Set(),
    parked: hidden,
    sources: new Set(),
    subscribers: new Set(),
  };

  streams.set(api, stream);
  stream.shown ??= watchTabs(api, stream);
  announce(stream);

  stream.unlisten ??= listen(api, stream);
  stream.subscribers.add(subscriber);
  connect(api, stream);

  return () => {
    stream.subscribers.delete(subscriber);

    if (stream.subscribers.size) {
      connect(api, stream);

      return;
    }

    stream.unlisten?.();
    clearTimeout(stream.retryTimer);
    clearTimeout(stream.hiddenTimer);
    stream.shown?.close();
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
 * skipped. A dropped stream reconnects with backoff (1 s doubling to 2 min), or within a second once
 * the browser is online again or the tab is shown, and then calls `onChange` with `resync: true`, as
 * does a tab that comes back after 60 s hidden, because changes sent while it was away are gone. A
 * tab opened in the background connects, then resyncs, when it is first shown. A change names the
 * record, not its values: fetch the ids to see them, with your own access. It reads the API route
 * from the admin's config.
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

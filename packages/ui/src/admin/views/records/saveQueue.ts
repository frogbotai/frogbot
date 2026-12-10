/** The changed paths of one record, as the nested object a REST `PATCH` sends. */
export type SavePatch = Record<string, unknown>;

/** One change to save: the record's key, the paths it changes and how to send them. */
export type SaveRequest<D> = {
  /** One record, such as `tasks:42`. Saves for the same key go one at a time. */
  key: string;
  patch: SavePatch;
  /** Sends the patch. A waiting change is sent with its latest caller's `send`. */
  send: (patch: SavePatch) => Promise<D>;
};

/** The saves of a page: one request in flight per record, the latest change waiting behind it. */
export type SaveQueue<D> = {
  /** Whether a record has a save in flight or waiting. */
  isPending: (key: string) => boolean;
  /** Calls every subscriber, such as when something else they show changed. */
  notify: () => void;
  /** How many records have a save in flight or waiting. */
  pending: () => number;
  /** Resolves with the saved document once this change, or a later one merged into it, lands. */
  save: (request: SaveRequest<D>) => Promise<D>;
  /** Calls `listener` whenever the number of pending records may have changed. */
  subscribe: (listener: () => void) => () => void;
};

type Waiter<D> = { reject: (error: unknown) => void; resolve: (doc: D) => void };

type Batch<D> = { patch: SavePatch; send: (patch: SavePatch) => Promise<D>; waiters: Waiter<D>[] };

type Entry<D> = { inFlight?: Batch<D>; waiting?: Batch<D> };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Merges a later patch over an earlier one: nested groups merge, every other value replaces. */
export function mergePatch(earlier: SavePatch, later: SavePatch): SavePatch {
  const merged: SavePatch = { ...earlier };

  for (const [key, value] of Object.entries(later)) {
    const before = merged[key];

    merged[key] = isPlainObject(before) && isPlainObject(value) ? mergePatch(before, value) : value;
  }

  return merged;
}

/**
 * A per-record save queue. While a record's save is in flight, a new change waits; later changes
 * merge into the waiting one, so only the latest goes out once the first settles. A failed save
 * drops the waiting change too and rejects every caller, so the view returns the record to the
 * last value the server confirmed. One request per record at a time also means an older answer
 * can never land after a newer one.
 */
export function createSaveQueue<D>(): SaveQueue<D> {
  const entries = new Map<string, Entry<D>>();
  const listeners = new Set<() => void>();

  const changed = () => listeners.forEach((listener) => listener());

  const flush = (key: string) => {
    const entry = entries.get(key);

    if (!entry || entry.inFlight) return;

    if (!entry.waiting) {
      entries.delete(key);
      changed();

      return;
    }

    const batch = entry.waiting;

    entry.inFlight = batch;
    entry.waiting = undefined;

    void batch.send(batch.patch).then(
      (doc) => {
        batch.waiters.forEach(({ resolve }) => resolve(doc));
        entry.inFlight = undefined;
        flush(key);
      },
      (error: unknown) => {
        const dropped = entry.waiting?.waiters ?? [];

        entry.waiting = undefined;
        [...batch.waiters, ...dropped].forEach(({ reject }) => reject(error));
        entry.inFlight = undefined;
        flush(key);
      },
    );
  };

  const save = ({ key, patch, send }: SaveRequest<D>) =>
    new Promise<D>((resolve, reject) => {
      const entry = entries.get(key) ?? {};
      const waiter = { reject, resolve };
      const isNew = !entries.has(key);

      entries.set(key, entry);

      entry.waiting = entry.waiting
        ? {
            patch: mergePatch(entry.waiting.patch, patch),
            send,
            waiters: [...entry.waiting.waiters, waiter],
          }
        : { patch, send, waiters: [waiter] };

      if (isNew) changed();
      flush(key);
    });

  return {
    isPending: (key) => entries.has(key),
    notify: changed,
    pending: () => entries.size,
    save,
    subscribe: (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
  };
}

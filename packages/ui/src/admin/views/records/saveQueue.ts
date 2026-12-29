import { mergePaths } from '../cells.js';

/** The changed paths of one record, as the nested object a REST `PATCH` sends. */
export type SavePatch = Record<string, unknown>;

/** One change to save: the record's key, the paths it changes and how to send them. */
export type SaveRequest<D> = {
  /** One record, such as `tasks:42`. Saves for the same key go one at a time. */
  key: string;
  patch: SavePatch;
  send: (patch: SavePatch) => Promise<D>;
  /** What `send` asks for, such as `PATCH ?locale=de`. Only changes that ask for the same merge. */
  sentAs: string;
};

/** The saves of a page: one request in flight per record, later changes waiting behind it. */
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

type Batch<D> = Omit<SaveRequest<D>, 'key'> & { waiters: Waiter<D>[] };

type Entry<D> = { inFlight: boolean; waiting: Batch<D>[] };

/**
 * A per-record save queue. While a record's save is in flight, a new change waits; the next one
 * merges into it when both are sent the same way, so only the latest goes out once the first
 * settles, and otherwise waits its own turn. A failed save drops the waiting changes sent the same
 * way too and rejects their callers, so the view returns the record to the last value the server
 * confirmed; a change sent another way, such as a delete, still goes out. One request per record at
 * a time also means an older answer can never land after a newer one.
 */
export function createSaveQueue<D>(): SaveQueue<D> {
  const entries = new Map<string, Entry<D>>();
  const listeners = new Set<() => void>();

  const changed = () => listeners.forEach((listener) => listener());

  const flush = (key: string) => {
    const entry = entries.get(key);

    if (!entry || entry.inFlight) return;

    const batch = entry.waiting.shift();

    if (!batch) {
      entries.delete(key);
      changed();

      return;
    }

    entry.inFlight = true;

    void batch.send(batch.patch).then(
      (doc) => {
        batch.waiters.forEach(({ resolve }) => resolve(doc));
        entry.inFlight = false;
        flush(key);
      },
      (error: unknown) => {
        const waiting = entry.waiting;
        const fails = ({ sentAs }: Batch<D>) => sentAs === batch.sentAs;

        entry.waiting = waiting.filter((other) => !fails(other));

        [batch, ...waiting.filter(fails)]
          .flatMap(({ waiters }) => waiters)
          .forEach(({ reject }) => reject(error));

        entry.inFlight = false;
        flush(key);
      },
    );
  };

  const save = ({ key, patch, send, sentAs }: SaveRequest<D>) =>
    new Promise<D>((resolve, reject) => {
      const entry = entries.get(key) ?? { inFlight: false, waiting: [] };
      const last = entry.waiting.at(-1);
      const waiter = { reject, resolve };
      const isNew = !entries.has(key);

      entries.set(key, entry);

      if (last?.sentAs === sentAs) {
        last.patch = mergePaths(last.patch, patch);
        last.waiters.push(waiter);
      } else {
        entry.waiting.push({ patch, send, sentAs, waiters: [waiter] });
      }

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

/** How long a toast with Undo stays; a merge, or the pointer leaving it, restarts the full time. */
export const UNDO_LIFE = 5000;
/** How long "Undoing…" stays after a successful undo before the toast closes. */
export const UNDO_CLOSE_DELAY = 600;

/** What kind of change a toast undoes. Changes of one kind on one view share one toast, which counts them. */
export type UndoKind =
  'added' | 'completed' | 'deleted' | 'duplicated' | 'edited' | 'moved' | 'resized';

/**
 * One record's change to undo. `revert` puts back `before`; when a merged toast holds two
 * changes to one record, the first change's `before` and the latest change's `revert` and
 * `since` are kept, so Undo returns the record to where it started.
 */
export type UndoChange<B = unknown> = {
  before: B;
  /** The record, such as `tasks:42`. */
  key: string;
  revert: (before: B, since?: string) => Promise<void>;
  /** The record's `updatedAt` after this change, for views that refuse to undo over a newer edit. */
  since?: string;
};

/** A live undo toast as the screen draws it. */
export type UndoToastState = {
  /** How many changes it undoes. */
  count: number;
  /** `frogbot-undo:<view>:<kind>`. */
  id: string;
  label: string;
  status: 'idle' | 'undoing';
};

/** One change to offer Undo for. */
export type UndoOffer = {
  changes: UndoChange[];
  kind: UndoKind;
  /** The toast's text for a number of merged records, such as `3 tasks moved`. */
  label: (count: number) => string;
  /** Runs after a successful undo, such as to reopen the record. Only a toast's latest offer counts. */
  onUndone?: () => void;
  /** The view it happened in, so the same kind of change merges only within one view. */
  view: string;
};

export type UndoTimers = {
  clear: (timer: number) => void;
  set: (run: () => void, ms: number) => number;
};

export type UndoToastsProps = {
  /** Removes a toast from the screen. */
  dismiss: (id: string) => void;
  /** Reports a failed undo for `count` records; `retry` runs those records' undo again. */
  fail: (error: unknown, count: number, retry: () => void) => void;
  /** Draws or redraws one undo toast on screen. */
  render: (toast: UndoToastState) => void;
  timers?: UndoTimers;
};

type Entry = {
  changes: Map<string, UndoChange>;
  id: string;
  label: (count: number) => string;
  onUndone?: () => void;
  status: 'idle' | 'undoing';
  timer?: number;
};

const browserTimers: UndoTimers = {
  clear: (timer) => window.clearTimeout(timer),
  set: (run, ms) => window.setTimeout(run, ms),
};

function mergeChange(earlier: UndoChange | undefined, later: UndoChange): UndoChange {
  return earlier ? { ...later, before: earlier.before } : later;
}

/**
 * The page's undo toasts. Each lives 5 s. A change of the same kind on the same view while one
 * is live merges into it (`3 tasks deleted`) and restarts its 5 s; other kinds stack beside it.
 * Hovering pauses a toast and leaving restarts its full 5 s. Undo reverts every merged record,
 * newest first so each lands back beside the neighbours it left, shows "Undoing…", and closes 600 ms after they all land; if any fail, it closes and
 * reports them with Retry, which reverts only those. Nothing here listens to Esc, so Esc never
 * dismisses an undo toast early.
 */
export function createUndoToasts({
  dismiss,
  fail,
  render,
  timers = browserTimers,
}: UndoToastsProps) {
  const entries = new Map<string, Entry>();

  const draw = (entry: Entry) =>
    render({
      count: entry.changes.size,
      id: entry.id,
      label: entry.label(entry.changes.size),
      status: entry.status,
    });

  const stop = (entry: Entry) => {
    if (entry.timer !== undefined) timers.clear(entry.timer);
    entry.timer = undefined;
  };

  const close = (entry: Entry) => {
    stop(entry);
    if (entries.get(entry.id) !== entry) return;
    entries.delete(entry.id);
    dismiss(entry.id);
  };

  const start = (entry: Entry) => {
    stop(entry);
    entry.timer = timers.set(() => close(entry), UNDO_LIFE);
  };

  const revertAll = async (
    changes: UndoChange[],
  ): Promise<{ change: UndoChange; error: unknown }[]> => {
    const failed: { change: UndoChange; error: unknown }[] = [];

    for (const change of [...changes].reverse()) {
      try {
        await change.revert(change.before, change.since);
      } catch (error) {
        failed.unshift({ change, error });
      }
    }

    return failed;
  };

  const report = (failed: { change: UndoChange; error: unknown }[]) => {
    const retry = () =>
      void revertAll(failed.map(({ change }) => change)).then((again) => {
        if (again.length) report(again);
      });

    fail(failed[0].error, failed.length, retry);
  };

  const push = ({ changes, kind, label, onUndone, view }: UndoOffer): string => {
    const id = `frogbot-undo:${view}:${kind}`;
    const live = entries.get(id);
    const merged = new Map(live?.status === 'idle' ? live.changes : []);

    for (const change of changes) {
      merged.set(change.key, mergeChange(merged.get(change.key), change));
    }

    const entry: Entry = { changes: merged, id, label, onUndone, status: 'idle' };

    if (live?.status === 'idle') stop(live);
    entries.set(id, entry);
    start(entry);
    draw(entry);

    return id;
  };

  const pause = (id: string) => {
    const entry = entries.get(id);

    if (entry?.status === 'idle') stop(entry);
  };

  const resume = (id: string) => {
    const entry = entries.get(id);

    if (entry?.status === 'idle') start(entry);
  };

  const undo = async (id: string) => {
    const entry = entries.get(id);

    if (!entry || entry.status !== 'idle') return;

    stop(entry);
    entry.status = 'undoing';
    draw(entry);

    const failed = await revertAll([...entry.changes.values()]);

    if (failed.length) {
      close(entry);
      report(failed);

      return;
    }

    entry.onUndone?.();
    entry.timer = timers.set(() => close(entry), UNDO_CLOSE_DELAY);
  };

  return { pause, push, resume, undo };
}

/** The page's undo toasts, as `createUndoToasts` returns them. */
export type UndoToasts = ReturnType<typeof createUndoToasts>;

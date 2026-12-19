'use client';

import { useCallback, useState, useSyncExternalStore } from 'react';

/** A run as the card reads it from `GET /api/deep-research-runs/:id`. */
export type Run = {
  title: string;
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  phase?: 'searching' | 'writing' | null;
  finishNow?: boolean | null;
  topics?: unknown;
  recent?: unknown;
  sources?: number | null;
  failedSearches?: number | null;
  /** The report stopped at the model's output limit; it was kept, marked as cut off. */
  cutOff?: boolean | null;
  error?: string | null;
  markdown?: string | null;
  cited?: unknown;
  report?: { id: number | string } | number | string | null;
};

/** One run's shared state: the card and its side-panel view read the same poll. */
export type RunView = {
  run?: Run;
  /** Why the run can't be shown any more; polling has stopped. */
  ended?: string;
  /** The last poll failed; the next one backs off. */
  reconnecting?: string;
  /** The last action failed, such as Save to Files. */
  notice?: string;
};

type Entry = {
  base: string;
  view: RunView;
  listeners: Set<() => void>;
  timer?: ReturnType<typeof setTimeout>;
  delay: number;
  active: boolean;
  generation: number;
};

const POLL_MS = 3000;
const MAX_POLL_MS = 60_000;

const ENDED = new Set(['done', 'failed', 'cancelled']);

const entries = new Map<string, Entry>();

function set(entry: Entry, patch: Partial<RunView>) {
  entry.view = { ...entry.view, ...patch };

  for (const listener of entry.listeners) listener();
}

function notifyDone(before: Run | undefined, after: Run) {
  if (after.status !== 'done' || !before || ENDED.has(before.status)) return;
  if (typeof document === 'undefined' || !document.hidden) return;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;

  new Notification('Research report is ready', { body: after.title });
}

async function poll(entry: Entry) {
  entry.timer = undefined;
  const generation = entry.generation;
  const current = () => entry.active && entry.generation === generation;

  try {
    const response = await fetch(`${entry.base}?depth=1`, { credentials: 'include' });
    if (!current()) return;

    if (response.status === 404 || response.status === 401 || response.status === 403) {
      set(entry, {
        ended:
          response.status === 404
            ? "This run isn't available. You may be signed out, or it was deleted."
            : 'Sign in again to see this run.',
        reconnecting: undefined,
      });

      return;
    }

    if (!response.ok) throw new Error(`error ${response.status}`);

    const run = (await response.json()) as Run;
    if (!current()) return;
    notifyDone(entry.view.run, run);
    entry.delay = POLL_MS;
    set(entry, { run, reconnecting: undefined });
    if (ENDED.has(run.status)) return;
  } catch (error) {
    if (!current()) return;
    entry.delay = Math.min(entry.delay * 2, MAX_POLL_MS);

    set(entry, {
      reconnecting: `Reconnecting… (${error instanceof Error ? error.message : String(error)})`,
    });
  }

  entry.timer = setTimeout(() => void poll(entry), entry.delay);
}

function restart(entry: Entry) {
  if (entry.timer) clearTimeout(entry.timer);
  entry.generation += 1;
  entry.delay = POLL_MS;
  void poll(entry);
}

function subscribe(runId: string, base: string, listener: () => void) {
  let entry = entries.get(runId);

  if (!entry) {
    entry = { base, view: {}, listeners: new Set(), delay: POLL_MS, active: true, generation: 0 };
    entries.set(runId, entry);
    void poll(entry);
  }

  const own = entry;
  own.listeners.add(listener);

  return () => {
    own.listeners.delete(listener);
    if (own.listeners.size > 0) return;
    own.active = false;
    if (own.timer) clearTimeout(own.timer);
    entries.delete(runId);
  };
}

const EMPTY: RunView = {};

/** Polls a run once for every card and panel that shows it, and offers its actions. */
export function useRun(runId: string | undefined, base: string) {
  const id = runId ?? '';
  const view = useSyncExternalStore(
    useCallback(
      (listener: () => void) => (id ? subscribe(id, base, listener) : () => undefined),
      [base, id],
    ),
    () => entries.get(id)?.view ?? EMPTY,
    () => EMPTY,
  );

  const [busy, setBusy] = useState<string>();

  const act = async (
    action: 'cancel' | 'finish' | 'retry' | 'save',
    failure: string,
    done: (body: Record<string, unknown>) => Partial<RunView>,
  ) => {
    const entry = entries.get(id);
    if (!entry) return;
    setBusy(action);

    try {
      const response = await fetch(`${base}/${action}`, { method: 'POST', credentials: 'include' });
      if (!response.ok) {
        set(entry, { notice: `${failure} (error ${response.status}).` });

        return;
      }

      set(entry, {
        notice: undefined,
        ...done((await response.json()) as Record<string, unknown>),
      });
    } catch (error) {
      set(entry, {
        notice: `${failure} (${error instanceof Error ? error.message : String(error)}).`,
      });
    } finally {
      setBusy(undefined);
    }
  };

  const patch = (change: Partial<Run>) => {
    const run = entries.get(id)?.view.run;

    return run ? { run: { ...run, ...change } } : {};
  };

  return {
    ...view,
    busy,
    stop: () =>
      act('cancel', 'Could not stop the run', () => patch({ status: 'cancelled', topics: [] })),
    finish: () => act('finish', 'Could not finish the run early', () => patch({ finishNow: true })),
    save: () =>
      act('save', 'Could not save the report to Files', (body) =>
        patch({ report: body.report as number | string }),
      ),
    retry: async () => {
      await act('retry', 'Could not start the run again', () => ({
        ...patch({
          status: 'queued',
          phase: null,
          finishNow: false,
          error: null,
          topics: [],
          recent: [],
          sources: 0,
          failedSearches: 0,
          cutOff: false,
        }),
        ended: undefined,
      }));

      const entry = entries.get(id);
      if (entry && entry.view.run?.status === 'queued') restart(entry);
    },
  };
}

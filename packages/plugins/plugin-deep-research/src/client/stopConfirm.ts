import { useCallback, useEffect, useSyncExternalStore } from 'react';

const confirming = new Set<string>();

const listeners = new Set<() => void>();

const views = new Map<string, number>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);

  return () => listeners.delete(listener);
}

function set(runId: string, value: boolean) {
  if (confirming.has(runId) === value) return;

  if (value) confirming.add(runId);
  else confirming.delete(runId);

  for (const listener of listeners) listener();
}

/**
 * Whether a run is asking "Stop this research?", shared by its card and its panel, so Stop on
 * one shows the question on both and an answer on either clears it. It's forgotten once no card
 * or panel shows the run.
 */
export function useStopConfirm(runId: string | undefined): [boolean, (value: boolean) => void] {
  const shown = useSyncExternalStore(
    subscribe,
    () => runId !== undefined && confirming.has(runId),
    () => false,
  );

  useEffect(() => {
    if (runId === undefined) return;

    views.set(runId, (views.get(runId) ?? 0) + 1);

    return () => {
      const left = (views.get(runId) ?? 1) - 1;

      if (left > 0) {
        views.set(runId, left);
      } else {
        views.delete(runId);
        set(runId, false);
      }
    };
  }, [runId]);

  const setShown = useCallback(
    (value: boolean) => {
      if (runId !== undefined) set(runId, value);
    },
    [runId],
  );

  return [shown, setShown];
}

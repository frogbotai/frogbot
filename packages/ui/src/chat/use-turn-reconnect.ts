import type { TurnState } from '@frogbotai/protocol';
import { useEffect, useRef, useState } from 'react';

const RECONNECT_ATTEMPTS = 120;
const RECONNECT_INTERVAL = 1_000;

/** Whether `error` says the connection was lost, in the words each browser uses. */
export function isConnectionError(error: Error): boolean {
  return (
    error instanceof TypeError && /fetch|network|load failed|input stream/i.test(error.message)
  );
}

function isRefusal(error: unknown): boolean {
  const status = error instanceof Error && 'status' in error ? Number(error.status) : 0;

  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

type TurnReconnectOptions = {
  loadState: () => Promise<TurnState>;
  resume: () => Promise<void>;
  onSettled: (state: Exclude<TurnState, 'running'> | undefined) => Promise<void>;
};

/**
 * Follows a reply whose stream was cut off for as long as the server says its turn is running, as
 * when another server resumes it. Call `end` when a stream ends normally or a person stops it.
 */
export function useTurnReconnect(key: string, options: TurnReconnectOptions) {
  const [reconnecting, setReconnecting] = useState(false);
  const run = useRef<AbortController | undefined>(undefined);
  const latest = useRef(options);
  latest.current = options;

  const end = () => {
    run.current?.abort();
    run.current = undefined;
    setReconnecting(false);
  };

  const follow = async (signal: AbortSignal) => {
    for (let attempt = 0; attempt < RECONNECT_ATTEMPTS; attempt++) {
      await new Promise((resolve) => window.setTimeout(resolve, RECONNECT_INTERVAL));

      if (signal.aborted) return undefined;

      try {
        const state = await latest.current.loadState();

        if (signal.aborted) return undefined;
        if (state !== 'running') return state;
      } catch (error) {
        if (isRefusal(error)) return undefined;

        continue;
      }

      await latest.current.resume();

      if (signal.aborted) return undefined;
    }

    return undefined;
  };

  const start = () => {
    if (run.current) return;

    const controller = new AbortController();

    run.current = controller;
    setReconnecting(true);

    void follow(controller.signal).then(async (state) => {
      if (controller.signal.aborted) return;

      await latest.current.onSettled(state);

      if (run.current === controller) end();
    });
  };

  useEffect(
    () => () => {
      run.current?.abort();
      run.current = undefined;
      setReconnecting(false);
    },
    [key],
  );

  return { reconnecting, isActive: () => run.current !== undefined, start, end };
}

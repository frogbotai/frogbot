'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** How much of each call's live output the chat keeps: the newest 64 KiB of characters. */
export const LIVE_OUTPUT_LIMIT = 64 * 1024;

const FLUSH_MS = 50;

type LiveCall = { length: number; text: string };

function isToolOutput(
  data: unknown,
): data is { toolCallId: string; offset: number; delta: string } {
  if (typeof data !== 'object' || data === null) return false;

  const { toolCallId, offset, delta } = data as Record<string, unknown>;

  return typeof toolCallId === 'string' && typeof offset === 'number' && typeof delta === 'string';
}

/**
 * The live output of a turn's running tool calls, by tool call id, built from `data-tool-output`
 * parts. A delta sent twice is dropped by its offset, and renders are batched.
 */
export function useLiveToolOutput() {
  const calls = useRef(new Map<string, LiveCall>());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [outputs, setOutputs] = useState<ReadonlyMap<string, string>>(() => new Map());

  const flush = useCallback(() => {
    timer.current = undefined;
    setOutputs(new Map([...calls.current].map(([id, call]) => [id, call.text])));
  }, []);

  const receive = useCallback(
    (part: { type: string; data?: unknown }) => {
      if (part.type !== 'data-tool-output' || !isToolOutput(part.data)) return;

      const { toolCallId, offset, delta } = part.data;
      const call = calls.current.get(toolCallId) ?? { length: 0, text: '' };
      const end = offset + delta.length;

      if (end <= call.length) return;

      const fresh = offset >= call.length ? delta : delta.slice(call.length - offset);

      calls.current.set(toolCallId, {
        length: end,
        text: (call.text + fresh).slice(-LIVE_OUTPUT_LIMIT),
      });

      timer.current ??= setTimeout(flush, FLUSH_MS);
    },
    [flush],
  );

  const clear = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    calls.current.clear();
    setOutputs(new Map());
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  return { outputs, receive, clear };
}

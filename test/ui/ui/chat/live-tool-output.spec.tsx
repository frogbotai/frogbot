import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  LIVE_OUTPUT_LIMIT,
  useLiveToolOutput,
} from '../../../../packages/ui/src/chat/live-tool-output';

const chunk = (toolCallId: string, offset: number, delta: string) => ({
  type: 'data-tool-output',
  data: { toolCallId, offset, delta },
});

describe('useLiveToolOutput', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function receive(parts: Array<{ type: string; data?: unknown }>) {
    const hook = renderHook(() => useLiveToolOutput());

    act(() => {
      for (const part of parts) hook.result.current.receive(part);

      vi.runAllTimers();
    });

    return hook;
  }

  it('appends each call’s deltas by tool call id', () => {
    const { result } = receive([
      chunk('a', 0, 'line 1\n'),
      chunk('b', 0, 'x'),
      chunk('a', 7, 'line 2\n'),
    ]);

    expect(result.current.outputs.get('a')).toBe('line 1\nline 2\n');
    expect(result.current.outputs.get('b')).toBe('x');
  });

  it('drops a delta it already has and keeps only the new end of an overlap', () => {
    const { result } = receive([chunk('a', 0, 'abc'), chunk('a', 0, 'abc'), chunk('a', 1, 'bcde')]);

    expect(result.current.outputs.get('a')).toBe('abcde');
  });

  it('ignores other data parts and malformed output', () => {
    const { result } = receive([
      { type: 'data-summary', data: { toolCallId: 'a', offset: 0, delta: 'no' } },
      { type: 'data-tool-output', data: { toolCallId: 'a', delta: 'no' } },
    ]);

    expect(result.current.outputs.size).toBe(0);
  });

  it('keeps the newest characters past the limit', () => {
    const { result } = receive([
      chunk('a', 0, 'x'.repeat(LIVE_OUTPUT_LIMIT)),
      chunk('a', LIVE_OUTPUT_LIMIT, 'tail'),
    ]);

    const text = result.current.outputs.get('a')!;

    expect(text).toHaveLength(LIVE_OUTPUT_LIMIT);
    expect(text.endsWith('tail')).toBe(true);
  });

  it('forgets everything on clear', () => {
    const { result } = receive([chunk('a', 0, 'line')]);

    act(() => result.current.clear());

    expect(result.current.outputs.size).toBe(0);
  });
});

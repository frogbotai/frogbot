import { act, renderHook } from '@testing-library/react';
import type { UIMessage } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { formatElapsed } from '../../../../packages/ui/src/chat/format-elapsed';
import {
  nextTurnClock,
  turnClockHidden,
  turnWaitsOnUser,
  useTurnClock,
} from '../../../../packages/ui/src/chat/use-turn-clock';

type Part = UIMessage['parts'][number];

const user = (id = 'u1'): UIMessage => ({
  id,
  role: 'user',
  parts: [{ type: 'text', text: 'Go' }],
});

const reply = (...parts: Part[]): UIMessage => ({ id: 'a1', role: 'assistant', parts });
const tool = (state: 'input-streaming' | 'input-available' | 'output-available'): Part =>
  state === 'output-available'
    ? { type: 'dynamic-tool', toolName: 'search', toolCallId: 't1', state, input: {}, output: 1 }
    : { type: 'dynamic-tool', toolName: 'search', toolCallId: 't1', state, input: {} };

const reasoning = (state: 'streaming' | 'done'): Part => ({ type: 'reasoning', text: 'Hm', state });
const text: Part = { type: 'text', text: 'Hi', state: 'streaming' };
const approval = (state: 'approval-requested' | 'approval-responded'): Part =>
  state === 'approval-requested'
    ? {
        type: 'dynamic-tool',
        toolName: 'close',
        toolCallId: 'c1',
        state,
        input: {},
        approval: { id: 'ap1' },
      }
    : {
        type: 'dynamic-tool',
        toolName: 'close',
        toolCallId: 'c1',
        state,
        input: {},
        approval: { id: 'ap1', approved: true },
      };

describe('formatElapsed', () => {
  it.each([
    [0, '0s'],
    [999, '0s'],
    [12_400, '12s'],
    [59_999, '59s'],
    [60_000, '1m 0s'],
    [79_000, '1m 19s'],
    [3_605_000, '1h 0m 5s'],
    [-5, '0s'],
    [Number.NaN, '0s'],
    [Infinity, '0s'],
  ])('%s ms reads %s', (ms, label) => expect(formatElapsed(ms)).toBe(label));
});

describe('nextTurnClock', () => {
  const run = { pending: true, waiting: false, resuming: false, turn: 'u1', reply: undefined };
  const wait = { pending: false, waiting: true, resuming: false, turn: 'u1', reply: 'a1' };
  const answered = { pending: false, waiting: false, resuming: true, turn: 'u1', reply: 'a1' };
  const idle = { pending: false, waiting: false, resuming: false, turn: 'u1', reply: 'a1' };
  const resume = { ...run, reply: 'a1' };

  it('starts when the turn starts and keeps its start while it runs', () => {
    const started = nextTurnClock(undefined, run, 1000);

    expect(started).toEqual({ startedAt: 1000, pausedMs: 0, turn: 'u1' });
    expect(nextTurnClock(started, run, 9000)).toBe(started);
  });

  it('pauses while the turn waits on the user and resumes from where it stopped', () => {
    const paused = nextTurnClock(nextTurnClock(undefined, run, 0), wait, 5000);

    expect(paused?.pausedAt).toBe(5000);
    expect(nextTurnClock(paused, answered, 8000)).toBe(paused);
    expect(nextTurnClock(paused, resume, 9000)).toEqual({
      startedAt: 0,
      pausedMs: 4000,
      reply: 'a1',
      turn: 'u1',
    });
  });

  it('starts over when a request drops the paused reply, as an edit or a retry does', () => {
    const paused = nextTurnClock(nextTurnClock(undefined, run, 0), wait, 5000);

    expect(nextTurnClock(paused, run, 9000)).toEqual({ startedAt: 9000, pausedMs: 0, turn: 'u1' });
    expect(nextTurnClock(paused, { ...run, reply: 'a2' }, 9000)).toMatchObject({
      startedAt: 9000,
      pausedMs: 0,
    });

    const resumed = nextTurnClock(paused, resume, 9000);

    expect(nextTurnClock(resumed, run, 9500)).toEqual({ startedAt: 9500, pausedMs: 0, turn: 'u1' });
  });

  it('ends when nothing runs or waits, and the next turn starts from 0', () => {
    const started = nextTurnClock(undefined, run, 0);

    expect(nextTurnClock(started, idle, 5000)).toBeUndefined();
    expect(nextTurnClock(undefined, wait, 5000)).toBeUndefined();
  });

  it('keeps its start across the ready gap before an automatic client tool resends the turn', () => {
    const gap = nextTurnClock(nextTurnClock(undefined, run, 0), answered, 7000);

    expect(gap).toEqual({ startedAt: 0, pausedMs: 0, pausedAt: 7000, reply: 'a1', turn: 'u1' });
    expect(nextTurnClock(gap, resume, 7010)).toEqual({
      startedAt: 0,
      pausedMs: 10,
      reply: 'a1',
      turn: 'u1',
    });
  });

  it('starts over when a new user message starts a new turn', () => {
    const paused = nextTurnClock(nextTurnClock(undefined, run, 0), wait, 5000);

    expect(nextTurnClock(paused, { ...run, turn: 'u2' }, 9000)).toEqual({
      startedAt: 9000,
      pausedMs: 0,
      turn: 'u2',
    });
  });
});

describe('turnClockHidden', () => {
  it.each<[string, UIMessage | undefined, boolean]>([
    ['no reply yet', user(), false],
    ['a reply with no tool, reasoning or text part', reply({ type: 'step-start' }), false],
    ['a tool call being written', reply(tool('input-streaming')), false],
    ['a running tool', reply(reasoning('done'), tool('input-available')), false],
    ['a finished tool', reply(tool('output-available'), { type: 'step-start' }), false],
    ['reasoning streaming', reply(tool('output-available'), reasoning('streaming')), true],
    ['finished reasoning', reply(reasoning('done')), true],
    ['finished reasoning after a tool', reply(tool('output-available'), reasoning('done')), true],
    ['an empty text part', reply({ type: 'text', text: '', state: 'streaming' }), false],
    ['a blank text part', reply({ type: 'text', text: '\n\n', state: 'streaming' }), false],
    [
      'a blank text part after a tool',
      reply(tool('output-available'), { type: 'text', text: ' \n', state: 'done' }),
      false,
    ],
    ['answer text', reply(tool('output-available'), text), true],
    ['finished text', reply({ type: 'text', text: 'Done', state: 'done' }), true],
    ['a tool step after text', reply(text, tool('input-available')), false],
    [
      'other parts after text',
      reply(text, { type: 'source-url', sourceId: 's', url: 'https://a.test' }),
      true,
    ],
  ])('%s → hidden %s', (_, message, hidden) => expect(turnClockHidden(message)).toBe(hidden));
});

describe('turnWaitsOnUser', () => {
  it.each<[string, UIMessage[], boolean, boolean]>([
    ['a pending turn', [user(), reply(approval('approval-requested'))], true, false],
    ['an approval to answer', [user(), reply(approval('approval-requested'))], false, true],
    ['a client tool waiting for input', [user(), reply(tool('input-available'))], false, true],
    ['an answered approval', [user(), reply(approval('approval-responded'))], false, false],
    ['a finished tool', [user(), reply(tool('output-available'))], false, false],
    ['no reply', [user()], false, false],
    [
      'an automatic approval',
      [
        user(),
        reply({
          type: 'dynamic-tool',
          toolName: 'close',
          toolCallId: 'c1',
          state: 'approval-requested',
          input: {},
          approval: { id: 'ap1', isAutomatic: true },
        }),
      ],
      false,
      false,
    ],
  ])('%s → %s', (_, messages, pending, waiting) =>
    expect(turnWaitsOnUser(messages, pending)).toBe(waiting),
  );
});

describe('useTurnClock', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
  });

  afterEach(() => vi.useRealTimers());

  const props = (messages: UIMessage[], pending: boolean, waiting = false) => ({
    messages,
    pending,
    waiting,
  });

  it('keeps one clock across tool, reasoning and tool, hiding it while thinking or text shows', () => {
    const { result, rerender } = renderHook(useTurnClock, { initialProps: props([user()], true) });

    expect(result.current).toEqual({ startedAt: 0, pausedMs: 0, hidden: false });

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    rerender(props([user(), reply(tool('input-available'))], true));

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    rerender(props([user(), reply(tool('output-available'), reasoning('streaming'))], true));

    expect(result.current).toEqual({ startedAt: 0, pausedMs: 0, hidden: true });

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    rerender(props([user(), reply(reasoning('done'), tool('input-available'))], true));

    expect(result.current).toEqual({ startedAt: 0, pausedMs: 0, hidden: false });

    rerender(props([user(), reply(tool('output-available'), text)], true));

    expect(result.current?.hidden).toBe(true);

    rerender(props([user(), reply(tool('output-available'), text)], false));

    expect(result.current).toBeUndefined();
  });

  it('keeps one clock when a client tool finishes mid-stream and the turn resends', () => {
    const { result, rerender } = renderHook(useTurnClock, { initialProps: props([user()], true) });

    vi.setSystemTime(3000);
    rerender(props([user(), reply(tool('input-available'))], true));
    vi.setSystemTime(7000);
    rerender(props([user(), reply(tool('output-available'))], true));
    rerender(props([user(), reply(tool('output-available'))], false));
    vi.setSystemTime(7010);
    rerender(props([user(), reply(tool('output-available'))], true));

    expect(result.current).toEqual({ startedAt: 0, pausedMs: 10, hidden: false });
  });

  it('pauses through an approval and the gap before the turn resumes', () => {
    const { result, rerender } = renderHook(useTurnClock, { initialProps: props([user()], true) });

    act(() => {
      vi.advanceTimersByTime(4000);
    });

    rerender(props([user(), reply(approval('approval-requested'))], false, true));

    expect(result.current).toBeUndefined();

    act(() => {
      vi.advanceTimersByTime(10_000);
    });

    rerender(props([user(), reply(approval('approval-responded'))], false));

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    rerender(props([user(), reply(approval('approval-responded'))], true));

    expect(result.current).toEqual({ startedAt: 0, pausedMs: 11_000, hidden: false });
  });

  it('works out the approval pause itself when no waiting flag is passed', () => {
    const { result, rerender } = renderHook(useTurnClock, {
      initialProps: { messages: [user()], pending: true },
    });

    vi.setSystemTime(4000);
    rerender({ messages: [user(), reply(approval('approval-requested'))], pending: false });
    vi.setSystemTime(17_000);
    rerender({ messages: [user(), reply(approval('approval-responded'))], pending: false });
    rerender({ messages: [user(), reply(approval('approval-responded'))], pending: true });

    expect(result.current).toEqual({ startedAt: 0, pausedMs: 13_000, hidden: false });
  });

  it('starts from 0 when the user edits their message while an approval waits', () => {
    const { result, rerender } = renderHook(useTurnClock, { initialProps: props([user()], true) });

    act(() => {
      vi.advanceTimersByTime(2000);
    });

    rerender(props([user(), reply(approval('approval-requested'))], false, true));

    act(() => {
      vi.advanceTimersByTime(1500);
    });

    rerender(props([user(), reply(approval('approval-requested'))], true));
    rerender(props([user()], true));

    expect(result.current).toEqual({ startedAt: 3500, pausedMs: 0, hidden: false });
  });

  it('starts the next turn from 0 after the last one ends', () => {
    const { result, rerender } = renderHook(useTurnClock, { initialProps: props([user()], true) });

    act(() => {
      vi.advanceTimersByTime(4000);
    });

    rerender(props([user(), reply(text)], false));

    act(() => {
      vi.advanceTimersByTime(4000);
    });

    rerender(props([user(), reply(text), user('u2')], true));

    expect(result.current).toEqual({ startedAt: 8000, pausedMs: 0, hidden: false });
  });
});

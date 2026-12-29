import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_IDLE_TIMEOUT,
  DEFAULT_TOOL_IDLE_TIMEOUT,
  turnWatchdog,
} from '../../../../../packages/frogbot/src/chat/turn/timeouts.js';

type Part = Parameters<ReturnType<typeof turnWatchdog>['part']>[0];

const toolCall = { type: 'tool-call', toolCallId: 'call-1', toolName: 'wait', input: {} } as Part;
const toolResult = {
  type: 'tool-result',
  toolCallId: 'call-1',
  toolName: 'wait',
  input: {},
  output: 'ok',
} as Part;

const textDelta = { type: 'text-delta', id: 't', text: 'Hi' } as Part;

describe('turnWatchdog', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('stops after idleTimeoutMs with no model output, 5 min by default', async () => {
    const watchdog = turnWatchdog();

    await vi.advanceTimersByTimeAsync(DEFAULT_IDLE_TIMEOUT - 2_000);
    watchdog.part(textDelta);
    await vi.advanceTimersByTimeAsync(DEFAULT_IDLE_TIMEOUT - 2_000);

    expect(watchdog.signal.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(3_000);

    expect(watchdog.signal.reason).toMatchObject({
      code: 'turn.timed-out',
      message: 'The model sent nothing for 5 min.',
    });

    watchdog.stop();
  });

  it('gives a running tool toolIdleTimeoutMs instead, reset by its output or heartbeat', async () => {
    const watchdog = turnWatchdog();

    watchdog.part(toolCall);
    await vi.advanceTimersByTimeAsync(DEFAULT_TOOL_IDLE_TIMEOUT - 2_000);
    watchdog.tool({ toolCallId: 'call-1' });
    await vi.advanceTimersByTimeAsync(DEFAULT_TOOL_IDLE_TIMEOUT - 2_000);

    expect(watchdog.signal.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(3_000);

    expect(watchdog.signal.reason).toMatchObject({
      code: 'turn.timed-out',
      message: 'A tool sent no output or heartbeat for 10 min.',
    });

    watchdog.stop();
  });

  it('tracks an approved call, which starts without a tool-call part, by its own start', async () => {
    const watchdog = turnWatchdog({ idleTimeoutMs: 60_000, toolIdleTimeoutMs: 600_000 });

    watchdog.tool({ toolCallId: 'approved-1', state: 'start' });

    for (let minute = 0; minute < 3; minute++) {
      await vi.advanceTimersByTimeAsync(60_000);
      watchdog.tool({ toolCallId: 'approved-1' });
    }

    expect(watchdog.signal.aborted).toBe(false);

    watchdog.tool({ toolCallId: 'approved-1', state: 'end' });
    await vi.advanceTimersByTimeAsync(61_000);

    expect(watchdog.signal.reason).toMatchObject({ message: 'The model sent nothing for 1 min.' });

    watchdog.stop();
  });

  it('returns to the model timeout once the tool settles', async () => {
    const watchdog = turnWatchdog({ idleTimeoutMs: 2_000, toolIdleTimeoutMs: 10_000 });

    watchdog.part(toolCall);
    await vi.advanceTimersByTimeAsync(5_000);
    watchdog.part(toolResult);

    expect(watchdog.signal.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(3_000);

    expect(watchdog.signal.aborted).toBe(true);

    watchdog.stop();
  });

  it('turns a timeout off with false, and caps the turn with maxDurationMs', async () => {
    const watchdog = turnWatchdog({ idleTimeoutMs: false, maxDurationMs: 30_000 });

    for (let elapsed = 0; elapsed < 28_000; elapsed += 1_000) {
      watchdog.part(textDelta);
      await vi.advanceTimersByTimeAsync(1_000);
    }

    expect(watchdog.signal.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(3_000);

    expect(watchdog.signal.reason).toMatchObject({
      message: 'The turn ran longer than its 30 s limit.',
    });

    watchdog.stop();
  });
});

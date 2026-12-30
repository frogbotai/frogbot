import { describe, expect, it } from 'vitest';

import {
  holdsThreadResults,
  isThreadNotice,
  usesThreads,
} from '../../../../../packages/frogbot/src/chat/turn/threadWakes.js';

describe('thread wake-ups', () => {
  it.each([
    [null, 3, false],
    [{}, 3, false],
    [{ threadWakes: 2, threadsHeld: false }, 3, false],
    [{ threadWakes: 3 }, 3, true],
    [{ threadWakes: 5 }, 10, false],
    [{ threadWakes: 0, threadsHeld: true }, 3, true],
  ])('holds results for turn %j with maxWakes %i: %s', (turn, maxWakes, held) => {
    expect(holdsThreadResults({ turn, maxWakes })).toBe(held);
  });

  it('knows a thread notice by its nonce, sent as code', () => {
    const code = { via: 'code' } as const;

    expect(isThreadNotice({ clientNonce: 'thread-notice:7:t1:completed', author: code })).toBe(
      true,
    );
    expect(isThreadNotice({ clientNonce: 'thread-notice:7:t1:completed', author: {} })).toBe(false);
    expect(isThreadNotice({ clientNonce: 'thread:call-1', author: code })).toBe(false);
    expect(isThreadNotice({ clientNonce: null })).toBe(false);
    expect(isThreadNotice({})).toBe(false);
  });

  it('keeps the wake columns only when some agent has threads', () => {
    expect(usesThreads({ agents: [{ threads: { agents: ['b'] } }, {}] })).toBe(true);
    expect(usesThreads({ agents: [{}] })).toBe(false);
    expect(usesThreads({})).toBe(false);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { recallHits, recallMemories } from '../../../../packages/frogbot/src/memory/prompt.js';
import {
  markMemoryAgentRun,
  type MemoryRunSource,
} from '../../../../packages/frogbot/src/memory/run-context.js';
import type { Memory, MemorySearchHit } from '../../../../packages/frogbot/src/memory/types.js';

const createdAt = '2026-01-01T00:00:00.000Z';

const memory: Memory = {
  id: '1',
  scope: 'agent',
  text: 'Acme pays net 30.',
  pinned: false,
  createdAt,
  updatedAt: createdAt,
};

const query = 'When does Acme pay?';

function setup(search: () => Promise<MemorySearchHit[]>) {
  const error = vi.fn();

  const source = {
    req: {
      frogbot: {
        config: { memory: {}, chat: { enabled: false }, agents: [{ slug: 'helper' }] },
        logger: { error },
        memory: { search: vi.fn(({ scope }) => (scope === 'agent' ? search() : [])) },
      },
    },
    agent: markMemoryAgentRun({ slug: 'helper' }),
  } as unknown as MemoryRunSource;

  return { error, source, search: vi.mocked(source.req.frogbot.memory.search) };
}

function after(ms: number): Promise<MemorySearchHit[]> {
  return new Promise((resolve) => setTimeout(() => resolve([{ memory, score: 1 }]), ms));
}

describe('memory recall', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([1_000, 3_000])('waits for a search that takes %i ms', async (ms) => {
    const { error, source } = setup(() => after(ms));
    const recalled = recallHits(source, query);

    await vi.advanceTimersByTimeAsync(ms);

    expect(await recalled).toEqual([memory]);
    expect(error).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ['takes 10 seconds', () => after(10_000)],
    ['never answers', () => new Promise<never>(() => {})],
    [
      'fails after the limit',
      () => new Promise<never>((_, reject) => setTimeout(() => reject(new Error('late')), 9_000)),
    ],
  ])('goes on after 5 seconds, logged once, when the search %s', async (_, search) => {
    const { error, source } = setup(search);
    const settled = vi.fn();
    const recalled = recallMemories(source, [{ role: 'user', content: query }]).then(settled);

    await vi.advanceTimersByTimeAsync(4_999);

    expect(settled).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await recalled;

    expect(settled).toHaveBeenCalledWith(undefined);

    await vi.advanceTimersByTimeAsync(10_000);

    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0]).toEqual([
      { agent: 'helper', err: new Error('Memory search took longer than 5000ms.') },
      '[frogbot] Memory recall failed; answering without recalled memories.',
    ]);
  });

  it('goes on at once, logged once, when the search fails', async () => {
    const failure = new Error('Embedding model failed.');
    const { error, source } = setup(() => Promise.reject(failure));

    expect(await recallHits(source, query)).toEqual([]);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0][0]).toEqual({ agent: 'helper', err: failure });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops waiting at once, without a log line, when the run is stopped', async () => {
    const { error, search, source } = setup(() => new Promise<never>(() => {}));
    const controller = new AbortController();
    const recalled = recallHits(source, query, { abortSignal: controller.signal });

    await vi.advanceTimersByTimeAsync(100);
    controller.abort();

    expect(await recalled).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);

    search.mockClear();

    expect(await recallHits(source, query, { abortSignal: controller.signal })).toEqual([]);
    expect(search).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });
});

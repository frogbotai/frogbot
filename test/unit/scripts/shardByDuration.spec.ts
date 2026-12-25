import { describe, expect, it } from 'vitest';

import { assignShards, type FileWork } from '../../browser/shardByDuration';

const file = (key: string, seconds: number, tests = 1): FileWork => ({
  key,
  seconds,
  parts: Array.from({ length: tests }, (_, index) => ({
    key: `${key} ${index}`,
    seconds: seconds / tests,
  })),
});

const totals = (files: FileWork[], total: number) => {
  const seconds = new Map(
    files.flatMap((entry) => [entry, ...entry.parts]).map((work) => [work.key, work.seconds]),
  );

  return [...assignShards(files, total)].reduce(
    (sums, [key, shard]) =>
      sums.map((sum, index) => (index === shard - 1 ? sum + seconds.get(key)! : sum)),
    Array.from({ length: total }, () => 0),
  );
};

describe('assignShards', () => {
  it('gives each shard about the same time, not the same number of files', () => {
    const files = [file('slow', 60), file('a', 20), file('b', 20), file('c', 20)];

    expect(Object.fromEntries(assignShards(files, 2))).toEqual({ slow: 1, a: 2, b: 2, c: 2 });
  });

  it('splits a file longer than an even share into its tests', () => {
    const files = [file('long', 80, 8), file('short', 20)];
    const shards = assignShards(files, 2);

    expect(shards.has('long')).toBe(false);
    expect(totals(files, 2)).toEqual([50, 50]);
  });

  it('assigns the same shards whatever order the files come in', () => {
    const files = [file('a', 10), file('b', 10), file('c', 30, 3), file('d', 5)];
    const sorted = (shards: Map<string, number>) => [...shards].sort();

    expect(sorted(assignShards(files, 3))).toEqual(sorted(assignShards([...files].reverse(), 3)));
  });

  it('runs everything in the only shard', () => {
    expect(Object.fromEntries(assignShards([file('a', 5), file('b', 9)], 1))).toEqual({
      a: 1,
      b: 1,
    });
  });
});

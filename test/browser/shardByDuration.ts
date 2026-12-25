import type { FullConfig, Reporter, Suite, TestCase } from '@playwright/test/reporter';

import durations from './durations.json' with { type: 'json' };

type Work = { key: string; seconds: number };

type Run = Parameters<NonNullable<Reporter['preprocess']>>[0];

export type FileWork = Work & { parts: Work[] };

/**
 * Splits test files over `total` shards so that each takes about as long. The longest file goes first,
 * always to the shard with the least work; a file longer than an even share is split into its tests.
 * Returns the shard of every key, counted from 1.
 */
export function assignShards(files: FileWork[], total: number): Map<string, number> {
  const share = files.reduce((sum, { seconds }) => sum + seconds, 0) / total;
  const shards = Array.from({ length: total }, () => 0);

  const queue = files
    .flatMap((file) => (file.seconds > share ? file.parts : [file]))
    .sort((a, b) => b.seconds - a.seconds || a.key.localeCompare(b.key));

  return new Map(
    queue.map(({ key, seconds }) => {
      const index = shards.indexOf(Math.min(...shards));

      shards[index] += seconds;

      return [key, index + 1];
    }),
  );
}

const recorded: Record<string, Record<string, number>> = durations;

const fileName = (file: Suite) => file.title.split('/').at(-1)!;

const recordedSeconds = (file: Suite) => recorded[file.parent!.title]?.[fileName(file)];

const testCount = (entry: Suite | TestCase) => ('allTests' in entry ? entry.allTests().length : 1);

function splitByDuration({
  suite,
  testRun,
  total,
  current,
}: Run & NonNullable<FullConfig['shard']>) {
  const dependencies = new Set(suite.suites.flatMap((entry) => entry.project()!.dependencies));

  const files = suite.suites
    .filter(({ title }) => !dependencies.has(title))
    .flatMap((project) => project.suites);

  const known = files.filter((file) => recordedSeconds(file) !== undefined);

  const secondsPerTest =
    known.reduce((sum, file) => sum + recordedSeconds(file), 0) /
      known.reduce((sum, file) => sum + testCount(file), 0) || 1;

  const entries = new Map<string, Suite | TestCase>();

  const work = files.map((file) => {
    const key = `${file.parent!.title} ${file.title}`;
    const seconds = recordedSeconds(file) ?? testCount(file) * secondsPerTest;

    entries.set(key, file);

    const parts = file.entries().map((entry, index) => {
      const partKey = `${key} ${index}`;

      entries.set(partKey, entry);

      return { key: partKey, seconds: (seconds * testCount(entry)) / testCount(file) };
    });

    return { key, seconds, parts };
  });

  for (const [key, shard] of assignShards(work, total)) {
    if (shard !== current) testRun.exclude(entries.get(key)!);
  }

  testRun.skipSharding();
}

/**
 * Replaces Playwright's `--shard`, which gives each shard the same number of tests, with shards that take
 * about the same time by `durations.json`. A file that isn't recorded yet counts as average. Every shard
 * still runs the projects a sharded one depends on.
 */
export default class ShardByDuration implements Reporter {
  printsToStdio(): boolean {
    return false;
  }

  preprocess(run: Run): Promise<void> {
    if (run.config.shard) splitByDuration({ ...run, ...run.config.shard });

    return Promise.resolve();
  }
}

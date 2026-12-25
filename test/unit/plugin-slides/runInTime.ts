import { runInNewContext } from 'node:vm';

/** Runs `task`, and throws when it takes over two seconds, even in a loop that never ends. */
export function runInTime(task: () => unknown): void {
  runInNewContext('task()', { task }, { timeout: 2_000 });
}

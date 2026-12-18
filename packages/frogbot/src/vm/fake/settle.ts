/** Runs synchronous work as a promise, so a throw becomes a rejection like it would in an adapter that awaits. */
export function settle<T>(run: () => T): Promise<T> {
  return new Promise((resolve) => resolve(run()));
}

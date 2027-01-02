const queues = new Map<string, Promise<unknown>>();

/**
 * Runs `work` after every earlier `work` with the same `key` in this process settles, so a check
 * and the write it guards, such as `maxActive` or `expectedTurnId`, hold for parallel tool calls.
 */
export async function oneAtATime<T>(key: string, work: () => Promise<T>): Promise<T> {
  const run = (queues.get(key) ?? Promise.resolve()).then(work);
  const settled = run.catch(() => {});

  queues.set(key, settled);

  try {
    return await run;
  } finally {
    if (queues.get(key) === settled) queues.delete(key);
  }
}

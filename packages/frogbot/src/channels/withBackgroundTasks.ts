/** Runs `fn`, then waits for all work it handed to `waitUntil`. A failure of `fn` itself wins; otherwise the work's failures are thrown together. */
export async function withBackgroundTasks<T>(
  message: string,
  fn: (waitUntil: (task: Promise<unknown>) => void) => Promise<T>,
): Promise<T> {
  const pending: Promise<unknown>[] = [];
  const errors: unknown[] = [];
  let result: T;

  const waitUntil = (task: Promise<unknown>) => {
    pending.push(
      task.catch((error: unknown) => {
        errors.push(error);
      }),
    );
  };

  try {
    result = await fn(waitUntil);
  } finally {
    while (pending.length) await Promise.all(pending.splice(0));
  }

  if (errors.length) throw new AggregateError(errors, message);

  return result;
}

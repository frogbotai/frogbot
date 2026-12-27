type StopHandler = () => Promise<unknown> | undefined;

const SIGNALS = ['SIGTERM', 'SIGINT'] as const;
const EXIT_GRACE_MS = 2000;

const handlers = new Set<StopHandler>();
let watching = false;

function runHandler(stop: StopHandler): Promise<unknown> | undefined {
  try {
    return stop();
  } catch {
    return undefined;
  }
}

function onSignal(signal: NodeJS.Signals) {
  const alone = process.listenerCount(signal) === 1;

  for (const name of SIGNALS) process.off(name, onSignal);

  watching = false;

  const stopping = [...handlers].map(runHandler).filter((stop) => stop !== undefined);

  if (!stopping.length) {
    if (alone) process.kill(process.pid, signal);

    return;
  }

  const stopped = Promise.allSettled(stopping);
  let timer: NodeJS.Timeout | undefined;
  const grace = new Promise((resolve) => {
    timer = setTimeout(resolve, EXIT_GRACE_MS);
  });

  const settled = Promise.race([stopped, grace]).finally(() => clearTimeout(timer));
  const exit = process.exit.bind(process);

  process.exit = ((code) => {
    void settled.then(() => exit(code));
  }) as typeof process.exit;

  if (alone) void settled.then(() => process.kill(process.pid, signal));
}

/**
 * Runs `stop` on the next SIGTERM or SIGINT, before the process's own listeners. Every caller shares
 * one listener, and the process ends as it would without it: by its own listeners, or by the signal
 * when it has none. A promise `stop` returns holds that end for up to 2 seconds. An error it
 * throws is ignored, so the others still run.
 */
export function onStopSignal(stop: StopHandler): void {
  handlers.add(stop);

  if (watching) return;

  watching = true;

  for (const name of SIGNALS) process.prependListener(name, onSignal);
}

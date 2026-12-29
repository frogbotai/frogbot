type StopHandler = () => Promise<unknown> | undefined;

const SIGNALS = ['SIGTERM', 'SIGINT'] as const;
const EXIT_GRACE_MS = 2000;

const handlers = new Set<StopHandler>();
const drains = new Set<() => Promise<unknown>>();
let drained: Promise<unknown> = Promise.resolve();
let watching = false;

function holdSignal() {}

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

  drained = Promise.allSettled([...drains].map((drain) => drain()));

  const stopping = [...handlers].map(runHandler).filter((stop) => stop !== undefined);

  if (!stopping.length && !drains.size) {
    if (alone) process.kill(process.pid, signal);

    return;
  }

  for (const name of SIGNALS) process.on(name, holdSignal);

  const stopped = Promise.allSettled([drained, ...stopping]);
  let timer: NodeJS.Timeout | undefined;
  const grace = drained.then(
    () =>
      new Promise((resolve) => {
        timer = setTimeout(resolve, EXIT_GRACE_MS);
      }),
  );

  const settled = Promise.race([stopped, grace]).finally(() => {
    clearTimeout(timer);

    for (const name of SIGNALS) process.off(name, holdSignal);
  });

  const exit = process.exit.bind(process);

  process.exit = ((code) => {
    void settled.then(() => exit(code));
  }) as typeof process.exit;

  if (alone) void settled.then(() => process.kill(process.pid, signal));
}

function watchSignals() {
  if (watching) return;

  watching = true;

  for (const name of SIGNALS) process.prependListener(name, onSignal);
}

/**
 * Runs `stop` on the next SIGTERM or SIGINT, before the process's own listeners. Every caller shares
 * one listener, and the process ends as it would without it: by its own listeners, or by the signal
 * when it has none. A promise `stop` returns holds that end for up to 2 seconds. An error it
 * throws is ignored, so the others still run.
 */
export function onStopSignal(stop: StopHandler): void {
  handlers.add(stop);
  watchSignals();
}

/**
 * Runs `drain` on SIGTERM or SIGINT, before the {@link onStopSignal} handlers, and holds the exit
 * until it settles. A second signal meanwhile waits for it too. The handlers' 2 seconds start once
 * every drain has settled, so `drain` bounds its own wait.
 */
export function drainOnStop(drain: () => Promise<unknown>): void {
  drains.add(drain);
  watchSignals();
}

/** Settles once every {@link drainOnStop} drain has, or at once when no signal has arrived. */
export function whenDrained(): Promise<unknown> {
  return drained;
}

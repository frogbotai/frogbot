import type * as PayloadModule from 'payload';
import type { PayloadRequest, SanitizedConfig } from 'payload';
import { BasePayload } from 'payload';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { jobsRun } from '../../../../packages/frogbot/src/bin/jobsRun.js';
import { CliError, exitCodeOf } from '../../../../packages/frogbot/src/bin/json.js';
import type { FrogBotSanitizedConfig } from '../../../../packages/frogbot/src/config/sanitized.js';
import { frogbotError } from '../../../../packages/frogbot/src/errors/catalog.js';
import { FrogBot } from '../../../../packages/frogbot/src/frogbot.js';
import {
  createDefaultRequest,
  getCachedFrogBot,
  resetFrogBotCache,
} from '../../../../packages/frogbot/src/getFrogBot.js';

const mocks = vi.hoisted(() => ({
  loadConfig: vi.fn(),
  payload: undefined as unknown as ReturnType<typeof makePayload>,
}));

vi.mock('../../../../packages/frogbot/src/config/load.js', () => ({
  loadConfig: mocks.loadConfig,
}));

vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof PayloadModule>()),
  createPayloadRequest: vi.fn(({ req, payload }) => Promise.resolve({ ...req, payload })),
}));

function outcome(run: Promise<void>): Promise<unknown> {
  return run.then(
    () => new Error('exit:0'),
    (error: unknown) => (error instanceof CliError ? new Error(`exit:${error.exitCode}`) : error),
  );
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

function makePayload() {
  return {
    config: { collections: [] },
    db: {},
    kv: {},
    logger: { warn: vi.fn(), error: vi.fn() },
    secret: 'worker-secret',
    init: vi.fn((_args: unknown): Promise<void> => Promise.resolve()),
    destroy: vi.fn((): Promise<void> => Promise.resolve()),
    jobs: {
      handleSchedules: vi.fn((_args: unknown): Promise<void> => Promise.resolve()),
      run: vi.fn((_args: unknown): Promise<void> => Promise.resolve()),
    },
  };
}

describe('jobs:run lifecycle', () => {
  let config: FrogBotSanitizedConfig;
  let payloadConfig: SanitizedConfig;

  let exit: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;

  let worker: Promise<unknown> | undefined;

  let onInit: ReturnType<typeof vi.fn>;

  let listeners: { SIGINT: number; SIGTERM: number };

  async function start(args = ['--cron', '* * * * * *']) {
    worker = outcome(jobsRun(args));

    await vi.waitFor(() => expect(onInit).toHaveBeenCalledOnce());

    await vi.advanceTimersByTimeAsync(0);
  }

  async function signal(signal: 'SIGINT' | 'SIGTERM' = 'SIGTERM') {
    process.emit(signal);

    const result = await worker;

    expect(result).toEqual(new Error('exit:0'));
  }

  function expectWorkerCleanup() {
    expect(process.listenerCount('SIGINT')).toBe(listeners.SIGINT);
    expect(process.listenerCount('SIGTERM')).toBe(listeners.SIGTERM);
    expect(vi.getTimerCount()).toBe(0);
  }

  beforeEach(() => {
    resetFrogBotCache();

    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-13T00:00:00Z'));
    vi.stubEnv('NODE_ENV', 'production');

    mocks.payload = makePayload();

    vi.spyOn(BasePayload.prototype, 'init').mockImplementation(async function (
      this: BasePayload,
      options,
    ) {
      const initialize = mocks.payload.init;

      Object.assign(this, mocks.payload);
      mocks.payload = this as unknown as ReturnType<typeof makePayload>;

      await initialize(options);

      return this;
    });

    onInit = vi.fn((_frogbot: FrogBot) => Promise.resolve());

    payloadConfig = {
      jobs: { autoRun: [{ cron: '* * * * * *', allQueues: true }] },
    } as SanitizedConfig;

    config = {
      collections: [],
      connections: [],
      chat: { enabled: false },
      _internal: {
        payloadConfig: Promise.resolve(payloadConfig),
        noEmail: true,
        triggers: {},
        autonumbers: [],
        autonumberKeys: [],
      },
      onInit,
    } as unknown as FrogBotSanitizedConfig;

    mocks.loadConfig.mockReset().mockResolvedValue(config);

    exit = vi.spyOn(process, 'exit').mockImplementation((code) => {
      throw new Error(`exit:${code}`);
    });

    error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    listeners = {
      SIGINT: process.listenerCount('SIGINT'),
      SIGTERM: process.listenerCount('SIGTERM'),
    };
  });

  afterEach(async () => {
    if (worker && process.listenerCount('SIGTERM') > listeners.SIGTERM) process.emit('SIGTERM');

    await worker;

    worker = undefined;
    resetFrogBotCache();

    expectWorkerCleanup();

    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('boots the real FrogBot runtime, retains app initialization, and passes it to tasks', async () => {
    let initialized = false;

    onInit.mockImplementation((frogbot: FrogBot) => {
      expect(frogbot).toBeInstanceOf(FrogBot);

      initialized = true;

      return Promise.resolve();
    });

    mocks.payload.init.mockImplementation(() => {
      expect(payloadConfig.jobs.autoRun).toEqual([]);
      expect(mocks.payload.jobs.run).not.toHaveBeenCalled();

      return Promise.resolve();
    });

    const payloadOnInit = vi.fn(() => {
      expect(initialized).toBe(false);

      return Promise.resolve();
    });

    Object.assign(mocks.payload.config, { onInit: payloadOnInit });

    mocks.payload.jobs.run.mockImplementation(async (args) => {
      const { req } = args as { req: PayloadRequest & { frogbot: FrogBot } };

      expect(payloadOnInit).toHaveBeenCalledOnce();
      expect(initialized).toBe(true);
      expect(req.frogbot).toBe(onInit.mock.calls[0][0]);
      expect(req.frogbot.jobs).toBe(mocks.payload.jobs);
      expect(req.payload).toBe(mocks.payload);
      expect(req.payload).toBeInstanceOf(BasePayload);
      expect(getCachedFrogBot()).toBe(req.frogbot);
      expect((await createDefaultRequest()).frogbot).toBe(req.frogbot);
    });

    await start([]);

    expect(mocks.payload.jobs.run).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(60_000);

    expect(mocks.payload.init).toHaveBeenCalledWith({
      config: payloadConfig,
      cron: false,
      disableOnInit: true,
    });
    expect(mocks.payload.jobs.run).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 10, queue: 'default', allQueues: false }),
    );
    expect(mocks.payload.jobs.handleSchedules).not.toHaveBeenCalled();

    await signal();

    expect(mocks.payload.destroy).toHaveBeenCalledOnce();
  });

  it('keeps the configured logger in production', async () => {
    const logger = { options: { level: 'trace' as const } };
    payloadConfig.logger = logger;

    await start();

    expect(mocks.payload.init.mock.calls[0][0]).toMatchObject({ config: { logger } });

    await signal();
  });

  it('logs synchronously outside production', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    payloadConfig.logger = { options: { level: 'trace' } };

    await start();

    expect(mocks.payload.init.mock.calls[0][0]).toMatchObject({ config: { logger: 'sync' } });

    await signal();
  });

  it('handles schedules before claiming jobs with the same queue and request', async () => {
    const order: string[] = [];

    mocks.payload.jobs.handleSchedules.mockImplementation(() => {
      order.push('schedule');

      return Promise.resolve();
    });

    mocks.payload.jobs.run.mockImplementation(() => {
      order.push('run');

      return Promise.resolve();
    });

    await start(['--cron=* * * * * *', '--handle-schedules', '--queue=mail', '--limit=6']);
    await vi.advanceTimersByTimeAsync(1000);

    expect(order).toEqual(['schedule', 'run']);

    const scheduleArgs = mocks.payload.jobs.handleSchedules.mock.calls[0][0];

    expect(mocks.payload.jobs.run).toHaveBeenCalledWith({
      ...(scheduleArgs as object),
      limit: 6,
      overrideAccess: true,
    });
    expect(scheduleArgs).toMatchObject({ queue: 'mail', allQueues: false });

    await signal();
  });

  it.each([false, true])('limit zero never claims jobs (scheduling=%s)', async (scheduling) => {
    await start([
      '--cron=* * * * * *',
      '--limit=0',
      '--all-queues',
      ...(scheduling ? ['--handle-schedules'] : []),
    ]);

    await vi.advanceTimersByTimeAsync(2000);

    expect(mocks.payload.jobs.run).not.toHaveBeenCalled();

    const scheduleArgs = [expect.objectContaining({ allQueues: true, queue: undefined })];

    expect(mocks.payload.jobs.handleSchedules.mock.calls).toEqual(
      scheduling ? [scheduleArgs, scheduleArgs] : [],
    );

    await signal();
  });

  it('skips overlapping ticks across scheduling and job execution', async () => {
    const scheduling = deferred();
    const running = deferred();

    mocks.payload.jobs.handleSchedules.mockImplementation(() => scheduling.promise);
    mocks.payload.jobs.run.mockImplementation(() => running.promise);

    await start(['--cron=* * * * * *', '--handle-schedules']);
    await vi.advanceTimersByTimeAsync(3000);

    expect(mocks.payload.jobs.handleSchedules).toHaveBeenCalledOnce();
    expect(mocks.payload.jobs.run).not.toHaveBeenCalled();

    scheduling.resolve();
    await vi.advanceTimersByTimeAsync(3000);

    expect(mocks.payload.jobs.run).toHaveBeenCalledOnce();
    expect(mocks.payload.jobs.handleSchedules).toHaveBeenCalledOnce();

    running.resolve();
    await vi.advanceTimersByTimeAsync(1000);

    expect(mocks.payload.jobs.run).toHaveBeenCalledTimes(2);

    await signal();
  });

  it.each(['SIGINT', 'SIGTERM'] as const)('drains active jobs on %s', async (shutdownSignal) => {
    const running = deferred();

    mocks.payload.jobs.run.mockImplementation(() => running.promise);

    await start();
    await vi.advanceTimersByTimeAsync(2000);

    process.emit(shutdownSignal);
    process.emit(shutdownSignal);
    await vi.advanceTimersByTimeAsync(2000);

    expect(mocks.payload.jobs.run).toHaveBeenCalledOnce();
    expect(mocks.payload.destroy).not.toHaveBeenCalled();
    expect(exit).not.toHaveBeenCalled();

    running.resolve();

    expect(await worker).toEqual(new Error('exit:0'));
    expect(mocks.payload.destroy).toHaveBeenCalledOnce();
  });

  it('drains scheduling on signal without starting another batch', async () => {
    const scheduling = deferred();

    mocks.payload.jobs.handleSchedules.mockImplementation(() => scheduling.promise);

    await start(['--cron=* * * * * *', '--handle-schedules']);
    await vi.advanceTimersByTimeAsync(1000);

    process.emit('SIGTERM');

    expect(mocks.payload.destroy).not.toHaveBeenCalled();

    scheduling.resolve();

    expect(await worker).toEqual(new Error('exit:0'));
    expect(mocks.payload.jobs.run).not.toHaveBeenCalled();
  });

  it.each([
    { method: 'handleSchedules', runs: 0 },
    { method: 'run', runs: 1 },
  ] as const)('cleans up and exits 1 after $method fails', async ({ method, runs }) => {
    mocks.payload.jobs[method].mockRejectedValue(new Error(`${method} failure`));

    await start(['--cron=* * * * * *', '--handle-schedules']);
    await vi.advanceTimersByTimeAsync(1000);

    expect(await worker).toEqual(new Error('exit:1'));
    expect(error).toHaveBeenCalledWith(`[frogbot] jobs:run failed: ${method} failure`);
    expect(mocks.payload.destroy).toHaveBeenCalledOnce();
    expect(mocks.payload.jobs.run).toHaveBeenCalledTimes(runs);
  });

  it.each([
    { phase: 'config', fail: (failure: Error) => mocks.loadConfig.mockRejectedValue(failure) },
    { phase: 'database', fail: (failure: Error) => mocks.payload.init.mockRejectedValue(failure) },
    { phase: 'application', fail: (failure: Error) => onInit.mockRejectedValue(failure) },
  ])('handles $phase initialization failure', async ({ phase, fail }) => {
    const failure = new Error(`${phase} failure`);

    fail(failure);

    worker = outcome(jobsRun([]));

    expect(await worker).toEqual(new Error('exit:1'));
    expect(error).toHaveBeenCalledWith(`[frogbot] jobs:run failed: ${phase} failure`);
    expect(mocks.payload.destroy).toHaveBeenCalledTimes(phase === 'config' ? 0 : 1);
    expect(mocks.payload.jobs.run).not.toHaveBeenCalled();
  });

  it('waits for initialization to settle when signalled during boot', async () => {
    const initializing = deferred();

    mocks.payload.init.mockImplementation(() => initializing.promise);

    worker = outcome(jobsRun([]));

    await vi.waitFor(() => expect(mocks.payload.init).toHaveBeenCalledOnce());

    process.emit('SIGTERM');

    expect(mocks.payload.destroy).not.toHaveBeenCalled();

    initializing.resolve();

    expect(await worker).toEqual(new Error('exit:0'));
    expect(onInit).not.toHaveBeenCalled();
    expect(mocks.payload.destroy).toHaveBeenCalledOnce();
  });

  it('drains application initialization before closing the database', async () => {
    const initializing = deferred();

    onInit.mockImplementation(() => initializing.promise);

    worker = outcome(jobsRun(['--cron=* * * * * *']));

    await vi.waitFor(() => expect(onInit).toHaveBeenCalledOnce());

    process.emit('SIGINT');
    await vi.advanceTimersByTimeAsync(3000);

    expect(mocks.payload.destroy).not.toHaveBeenCalled();
    expect(mocks.payload.jobs.run).not.toHaveBeenCalled();
    expect(getCachedFrogBot()).toBeNull();

    initializing.resolve();

    expect(await worker).toEqual(new Error('exit:0'));
    expect(mocks.payload.destroy).toHaveBeenCalledOnce();
  });

  it('does not open a database after a signal received while loading configuration', async () => {
    const loading = deferred();

    mocks.loadConfig.mockImplementation(async () => {
      await loading.promise;

      return config;
    });

    worker = outcome(jobsRun([]));
    process.emit('SIGTERM');
    loading.resolve();

    expect(await worker).toEqual(new Error('exit:0'));
    expect(mocks.payload.init).not.toHaveBeenCalled();
    expect(mocks.payload.destroy).not.toHaveBeenCalled();
  });

  it('closes the runtime if request creation fails', async () => {
    await start();

    const frogbot = onInit.mock.calls[0][0] as FrogBot;

    vi.spyOn(frogbot, 'createRequest').mockRejectedValue(new Error('request failure'));

    await vi.advanceTimersByTimeAsync(1000);

    expect(await worker).toEqual(new Error('exit:1'));
    expect(mocks.payload.jobs.run).not.toHaveBeenCalled();
    expect(mocks.payload.destroy).toHaveBeenCalledOnce();
  });

  it('throws a FrogBotError raised while booting with its own code and catalog exit', async () => {
    const invalid = frogbotError('request.invalid', '`queue` must be a string.');

    mocks.loadConfig.mockRejectedValue(invalid);

    expect(await jobsRun([]).catch((thrown: unknown) => thrown)).toBe(invalid);
    expect(exitCodeOf(invalid)).toBe(2);
  });

  it('keeps signal handlers installed until cleanup finishes and reports cleanup failure', async () => {
    const destroying = deferred();

    mocks.payload.destroy.mockImplementation(async () => {
      await destroying.promise;

      throw new Error('cleanup failure');
    });

    await start();

    process.emit('SIGTERM');
    await vi.advanceTimersByTimeAsync(0);
    process.emit('SIGINT');

    expect(exit).not.toHaveBeenCalled();

    destroying.resolve();

    expect(await worker).toEqual(new Error('exit:1'));
    expect(mocks.payload.destroy).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledWith('[frogbot] jobs:run failed: cleanup failure');
  });

  it.each([['--help'], ['--limit=-1'], ['--cron=invalid']])(
    'handles %j without initializing resources',
    async (arg) => {
      const code = arg === '--help' ? 0 : 2;

      expect(await outcome(jobsRun([arg]))).toEqual(new Error(`exit:${code}`));

      expect(mocks.loadConfig).not.toHaveBeenCalled();
      expect(mocks.payload.init).not.toHaveBeenCalled();
      expect(mocks.payload.destroy).not.toHaveBeenCalled();
    },
  );

  it('prints the Croner reason for an invalid --cron', async () => {
    expect(await outcome(jobsRun(['--cron=bogus']))).toEqual(new Error('exit:2'));

    const [[message], [usage]] = error.mock.calls as [[string], [string]];

    expect(message).toContain('[frogbot] jobs:run: Invalid --cron expression: bogus');
    expect(message).toContain(
      "\n  Caused by: TypeError: CronPattern: invalid configuration format ('bogus')",
    );
    expect(message).not.toContain('croner.js');
    expect(usage).toContain('[frogbot] usage: frogbot jobs:run');
  });
});

import { AsyncLocalStorage } from 'node:async_hooks';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setImmediate } from 'node:timers/promises';

import { _internal_jobSystemGlobals } from 'payload';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FROGBOT_QUEUE, frogbotAutoRun } from '../../../../packages/frogbot/src/jobs/autoRun.js';
import { stopJobs } from '../../../../packages/frogbot/src/jobs/stop.js';
import type { JobsConfig } from '../../../../packages/frogbot/src/jobs/types.js';
import { withoutWake } from '../../../../packages/frogbot/src/jobs/wake.js';
import { jobRow, nativeRunner } from './nativeRunner.js';

type Row = ReturnType<typeof jobRow>;

let runtime: Awaited<ReturnType<typeof nativeRunner>> | undefined;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-25T12:00:01.000Z'), toFake: ['Date'] });
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  _internal_jobSystemGlobals.shouldAutoRun = true;

  await runtime?.payload.destroy();

  runtime = undefined;
});

async function server({
  jobs = {},
  crons = true,
  onRun,
}: { jobs?: JobsConfig; crons?: boolean; onRun?: () => void } = {}) {
  const rows: Row[] = [];
  const ran: string[] = [];
  const gates = new Map<string, PromiseWithResolvers<void>>();
  let busy = 0;
  let id = 0;
  let mostAtOnce = 0;

  const handler = async ({ input }: { input: object }) => {
    const { name } = input as { name: string };

    mostAtOnce = Math.max(mostAtOnce, ++busy);
    ran.push(name);
    onRun?.();

    await gates.get(name)?.promise;

    busy--;

    if (name.startsWith('fail')) throw new Error(name);

    return { output: {} };
  };

  runtime = await nativeRunner({
    rows,
    jobs: {
      autoRun: [frogbotAutoRun(FROGBOT_QUEUE)],
      deleteJobOnComplete: false,
      ...jobs,
      tasks: [
        { slug: 'work', handler },
        { slug: 'retried', retries: 5, handler },
        {
          slug: 'summary',
          concurrency: { key: ({ input }) => (input as { name: string }).name, supersedes: true },
          handler,
        },
      ],
    },
  });

  const { database, payload } = runtime;

  database.create = vi.fn(({ data }) => {
    const now = new Date().toISOString();
    const row = { ...jobRow(++id), createdAt: now, updatedAt: now, ...data } as Row;

    rows.push(row);

    return Promise.resolve(structuredClone(row));
  }) as typeof database.create;

  database.findGlobal = vi.fn(() => Promise.resolve({})) as typeof database.findGlobal;

  runtime.install();

  if (crons) await payload._initializeCrons();

  const queue = (name: string, args: Record<string, unknown> = {}) =>
    payload.jobs.queue({
      task: 'work',
      queue: FROGBOT_QUEUE,
      input: { name },
      overrideAccess: true,
      ...args,
    });

  const tick = async () => {
    vi.setSystemTime(Date.now() + 60_000);

    await payload.crons[0].trigger();

    vi.setSystemTime(Date.now() + 1_000);
  };

  const settled = async () => {
    for (let turn = 0; turn < 100; turn++) await setImmediate();
  };

  return { ...runtime, gates, mostAtOnce: () => mostAtOnce, queue, ran, rows, settled, tick };
}

describe("queueing on FrogBot's queue", () => {
  it('runs the job at once instead of at the next minute', async () => {
    const { queue, ran, rows } = await server();

    await queue('hello');

    await vi.waitFor(() => expect(rows[0].completedAt).toBeTruthy());

    expect(ran).toEqual(['hello']);
  });

  it('runs jobs outside the page render that started the server', async () => {
    const http = createServer((_, res) => res.end()).listen(0);

    await once(http, 'listening');

    const render = new AsyncLocalStorage<string>();
    const seen: (string | undefined)[] = [];
    const { queue, rows, tick } = await render.run('first page', () =>
      server({ onRun: () => seen.push(render.getStore()) }),
    );

    await fetch(`http://localhost:${(http.address() as AddressInfo).port}`);
    await queue('queued');
    await vi.waitFor(() => expect(rows[0].completedAt).toBeTruthy());
    await queue('later', { waitUntil: new Date(Date.now() + 1000) });
    await tick();
    await vi.waitFor(() => expect(rows[1].completedAt).toBeTruthy());

    expect(seen).toEqual([undefined, undefined]);

    http.close();
  });

  it('leaves the first render once a second request arrives, even mid-backlog', async () => {
    const http = createServer((_, res) => res.end()).listen(0);

    await once(http, 'listening');

    const render = new AsyncLocalStorage<string>();
    const seen: (string | undefined)[] = [];
    const { gates, queue, rows, ran } = await render.run('first page', () =>
      server({ onRun: () => seen.push(render.getStore()) }),
    );

    const names = Array.from({ length: 10 }, (_, i) => `job${i}`);

    for (const name of names) gates.set(name, Promise.withResolvers<void>());

    for (const name of names) await queue(name);

    await vi.waitFor(() => expect(ran).toHaveLength(10));

    await fetch(`http://localhost:${(http.address() as AddressInfo).port}`);
    await queue('after');

    for (const name of names) gates.get(name)?.resolve();

    await vi.waitFor(() => expect(rows.at(-1)?.completedAt).toBeTruthy());

    expect(seen.at(-1)).toBeUndefined();

    http.close();
  });

  it('runs a job another job queues', async () => {
    const { gates, queue, ran } = await server();

    gates.set('first', Promise.withResolvers<void>());

    await queue('first');
    await vi.waitFor(() => expect(ran).toEqual(['first']));
    await queue('second');
    await vi.waitFor(() => expect(ran).toEqual(['first', 'second']));

    gates.get('first')!.resolve();
  });

  it('leaves a job its caller starts by id to that caller', async () => {
    const { payload, queue, ran, settled } = await server();

    const job = await withoutWake(() => queue('own'));

    await settled();

    expect(ran).toEqual([]);

    await payload.jobs.runByID({ id: job.id, overrideAccess: true });

    expect(ran).toEqual(['own']);
  });

  it('waits for the transaction to commit, and runs nothing after a rollback', async () => {
    const { payload, database, queue, ran, req, settled } = await server();

    database.sessions = { kept: {}, undone: {} } as never;

    await queue('kept', { req: { ...req, transactionID: 'kept' } });
    await queue('undone', { req: { ...req, transactionID: 'undone' } });
    await settled();

    expect(ran).toEqual([]);

    const claims = vi.spyOn(payload.db, 'updateJobs');

    await payload.db.rollbackTransaction('undone');
    await settled();

    expect(claims).not.toHaveBeenCalled();

    await payload.db.commitTransaction('kept');
    await vi.waitFor(() => expect(ran).toContain('kept'));
  });

  it.each<[string, Parameters<typeof server>[0], Record<string, unknown>]>([
    ['a process that runs no crons', { crons: false }, {}],
    ["the app's own queue", {}, { queue: 'app' }],
    ['a job that waits for a time', {}, { waitUntil: new Date(Date.now() + 60_000) }],
    ['autorun turned off', { jobs: { shouldAutoRun: () => false } }, {}],
  ])('starts nothing for %s', async (_, options, args) => {
    const { queue, ran, settled } = await server(options);

    await queue('job', args);
    await settled();

    expect(ran).toEqual([]);
  });

  it.each(['VERCEL', 'AWS_LAMBDA_FUNCTION_NAME', 'K_SERVICE'])(
    'starts nothing on a serverless host (%s), whose process stops between requests',
    async (name) => {
      vi.stubEnv(name, '1');

      const { queue, ran, settled, tick } = await server();

      await queue('job');
      await settled();

      expect(ran).toEqual([]);

      await tick();

      expect(ran).toEqual(['job']);
    },
  );

  it('starts nothing once the server is stopping', async () => {
    const { payload, queue, ran, settled } = await server();

    await stopJobs({ payload });
    await queue('job');
    await settled();

    expect(ran).toEqual([]);
  });
});

describe("FrogBot's runner", () => {
  it('runs every waiting job on one tick, 10 at once, while a slow job holds one place', async () => {
    const { gates, mostAtOnce, payload, queue, ran, rows, settled, tick } = await server({
      crons: false,
    });

    for (let i = 0; i < 45; i++) {
      gates.set(`job-${i}`, Promise.withResolvers<void>());

      await queue(`job-${i}`);
    }

    await payload._initializeCrons();
    await tick();
    await settled();

    expect(ran).toHaveLength(10);

    for (let i = 1; i < 45; i++) gates.get(`job-${i}`)!.resolve();

    await vi.waitFor(() => expect(rows.filter((row) => row.completedAt)).toHaveLength(44));

    expect(new Set(ran).size).toBe(45);
    expect(mostAtOnce()).toBe(10);

    gates.get('job-0')!.resolve();

    await vi.waitFor(() => expect(rows[0].completedAt).toBeTruthy());

    expect(ran).toHaveLength(45);
  });

  it('keeps going after a job that fails, and retries it on the next tick', async () => {
    const { queue, ran, settled, tick } = await server();

    await queue('fail', { task: 'retried' });
    await queue('next');
    await vi.waitFor(() => expect(ran).toEqual(['fail', 'next']));
    await queue('later');
    await settled();

    expect(ran).toEqual(['fail', 'next', 'later']);

    await tick();
    await vi.waitFor(() => expect(ran).toEqual(['fail', 'next', 'later', 'fail']));
  });

  it('runs a job that newer ones replace once a tick, however often it is queued', async () => {
    const { database, gates, queue, ran, rows, settled, tick } = await server();

    database.deleteMany = vi.fn(({ where }) => {
      const [{ concurrencyKey }] = where.and as [{ concurrencyKey: { equals: string } }];
      const old = rows.findIndex(
        (row) =>
          row.concurrencyKey === concurrencyKey.equals && !row.processingUntil && !row.completedAt,
      );

      if (old >= 0) rows.splice(old, 1);

      return Promise.resolve();
    }) as typeof database.deleteMany;

    for (let save = 0; save < 20; save++) {
      await queue('record', { task: 'summary' });
      await queue(`other-${save}`);
    }

    await vi.waitFor(() => expect(ran).toHaveLength(20));
    await settled();

    expect(ran).not.toContain('record');

    gates.set('slow', Promise.withResolvers<void>());

    await queue('slow');
    await tick();
    await vi.waitFor(() => expect(ran.filter((name) => name === 'record')).toHaveLength(1));

    for (let save = 0; save < 20; save++) await queue('record', { task: 'summary' });

    gates.get('slow')!.resolve();

    await settled();

    expect(ran.filter((name) => name === 'record')).toHaveLength(1);

    await tick();
    await vi.waitFor(() => expect(ran.filter((name) => name === 'record')).toHaveLength(2));
  });
});

describe('limits on the runner', () => {
  it('never runs more jobs at once than the runner entry limit', async () => {
    const { gates, mostAtOnce, payload, queue, ran, settled } = await server({
      jobs: { autoRun: [{ ...frogbotAutoRun(FROGBOT_QUEUE), limit: 2 }] },
    });

    for (let i = 0; i < 6; i++) {
      gates.set(`limited-${i}`, Promise.withResolvers<void>());
      await queue(`limited-${i}`);
    }

    await payload.crons[0].trigger();
    await settled();

    expect(ran.length).toBeGreaterThan(0);
    expect(mostAtOnce()).toBeLessThanOrEqual(2);

    for (const gate of gates.values()) gate.resolve();
  });

  it('does not retry a job that fails within the tick that started it before the next tick', async () => {
    const { gates, payload, queue, ran, settled } = await server({ crons: false });
    await queue('fail-fast', { task: 'retried' });

    for (let i = 0; i < 10; i++) {
      gates.set(`slow-${i}`, Promise.withResolvers<void>());
      await queue(`slow-${i}`);
    }

    await payload._initializeCrons();
    vi.setSystemTime(Date.now() + 60_000);
    await payload.crons[0].trigger();
    await settled();

    expect(ran.filter((name) => name === 'fail-fast')).toHaveLength(1);

    vi.setSystemTime(Date.now() + 5_000);
    gates.get('slow-0')!.resolve();
    await settled();

    expect(ran.filter((name) => name === 'fail-fast')).toHaveLength(1);

    for (const gate of gates.values()) gate.resolve();
  });

  it("starts nothing while Payload's global autorun switch is off", async () => {
    const { queue, ran, settled } = await server();
    _internal_jobSystemGlobals.shouldAutoRun = false;
    await queue('global-off');
    await settled();

    expect(ran).toEqual([]);
  });

  it('leaves a retry that comes due between checks for the next check', async () => {
    const { queue, ran, settled, tick } = await server();

    await queue('fail-later', { task: 'retried' });
    await vi.waitFor(() => expect(ran).toEqual(['fail-later']));
    await settled();
    await tick();
    await settled();

    const before = ran.length;

    vi.setSystemTime(Date.now() + 30_000);
    await queue('other');
    await vi.waitFor(() => expect(ran).toContain('other'));
    await settled();

    expect(ran).toHaveLength(before + 1);
  });

  it('starts jobs again after the autoRun function failed once', async () => {
    let calls = 0;

    const { queue, ran, settled } = await server({
      jobs: {
        autoRun: () => {
          if (++calls === 2) throw new Error('Not ready.');

          return [frogbotAutoRun(FROGBOT_QUEUE)];
        },
      },
    });

    await queue('first');
    await settled();

    expect(ran).toEqual([]);

    await queue('second');
    await vi.waitFor(() => expect(ran).toContain('second'));
  });
});

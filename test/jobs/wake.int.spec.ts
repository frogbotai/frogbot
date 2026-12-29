import { definePlugin, FROGBOT_QUEUE } from 'frogbot';
import {
  BasePayload,
  commitTransaction,
  createPayloadRequest,
  initTransaction,
  killTransaction,
} from 'payload';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';

import { stopJobs } from '../../packages/frogbot/dist/jobs/stop.js';
import { adapterName, bootJobsFixture } from './fixture.js';

const replaced: string[] = [];

const tasksPlugin = definePlugin({
  slug: 'wake',
  plugin: ({ config }) => ({
    ...config,
    jobs: {
      ...config.jobs,
      tasks: [
        ...(config.jobs?.tasks ?? []),
        {
          slug: 'replaced',
          concurrency: { key: () => 'replaced', supersedes: true },
          handler: ({ input }) => {
            replaced.push((input as { marker: string }).marker);

            return { output: {} };
          },
        },
      ],
    },
  }),
});

let fixture: Awaited<ReturnType<typeof bootJobsFixture>>;
const servers: BasePayload[] = [];

beforeAll(async () => {
  fixture = await bootJobsFixture({
    transactions: true,
    config: { plugins: [tasksPlugin()] },
    jobs: {
      workflows: [
        {
          slug: 'flow',
          queue: FROGBOT_QUEUE,
          handler: async ({ job, tasks }) => {
            await tasks['record-effect']('record', { input: job.input as { marker: string } });
          },
        },
      ],
    },
  });
});

afterEach(async () => {
  for (const gate of fixture.gates.values()) gate.release.resolve();

  fixture.gates.clear();

  await Promise.all(servers.splice(0).map((payload) => stopJobs({ payload })));
});

afterAll(async () => {
  await fixture?.shutdown();
});

async function startServer({ cron = '0 0 1 1 *' } = {}) {
  const { config } = fixture.payload;
  const autoRun = Array.isArray(fixture.autoRun) ? fixture.autoRun : [];
  const server = new BasePayload();

  servers.push(server);

  await server.init({
    config: {
      ...config,
      jobs: { ...config.jobs, autoRun: autoRun.map((entry) => ({ ...entry, cron })) },
    },
    cron: true,
    disableOnInit: true,
  });

  return server;
}

function queue(server: BasePayload, marker: string, args: Record<string, unknown> = {}) {
  return server.jobs.queue({
    task: 'record-effect',
    queue: FROGBOT_QUEUE,
    input: { marker },
    overrideAccess: true,
    ...args,
  });
}

async function effects(marker: string) {
  const { docs } = await fixture.payload.find({
    collection: 'effects',
    where: { marker: { like: marker } },
    overrideAccess: true,
    pagination: false,
  });

  return docs as unknown as { jobRecord: string; marker: string }[];
}

it('starts a queued task or workflow without a tick, and leaves a replaceable task for one', async () => {
  const server = await startServer();

  await queue(server, 'latest', { task: 'replaced' });
  await queue(server, 'task-now');
  await queue(server, 'flow-now', { task: undefined, workflow: 'flow' });

  await vi.waitFor(async () => expect(await effects('now')).toHaveLength(2), { timeout: 5_000 });

  expect(replaced).toEqual([]);

  await server.crons[0].trigger();
  await vi.waitFor(() => expect(replaced).toEqual(['latest']), { timeout: 5_000 });
});

it('starts a job when its transaction commits, and none after a rollback', async () => {
  const server = await startServer();
  const kept = await createPayloadRequest({ payload: server });
  const undone = await createPayloadRequest({ payload: server });

  await initTransaction(undone);
  await queue(server, 'transaction-undone', { req: undone });
  await killTransaction(undone);

  await initTransaction(kept);
  await queue(server, 'transaction-kept', { req: kept });

  expect(await effects('transaction')).toEqual([]);

  await commitTransaction(kept);

  await vi.waitFor(async () => expect(await effects('transaction')).toHaveLength(1), {
    timeout: 5_000,
  });

  expect((await effects('transaction'))[0].marker).toBe('transaction-kept');
});

it.skipIf(adapterName === 'sqlite')('runs each job once when two servers share it', async () => {
  const [one, two] = [await startServer(), await startServer()];

  for (let i = 0; i < 40; i++) await queue(i % 2 ? one : two, `shared-${i}`);

  await vi.waitFor(async () => expect(await effects('shared')).toHaveLength(40), {
    timeout: 20_000,
  });

  expect(new Set((await effects('shared')).map(({ jobRecord }) => jobRecord)).size).toBe(40);
});

it('leaves the rest of the queue to the next server when it stops half way', async () => {
  const stopping = await startServer();

  for (let i = 0; i < 15; i++) {
    fixture.gates.set(`stop-${i}`, {
      entered: Promise.withResolvers<void>(),
      release: Promise.withResolvers<void>(),
    });

    await queue(stopping, `stop-${i}`);
  }

  await fixture.gates.get('stop-9')!.entered.promise;
  await stopJobs({ payload: stopping });

  for (const gate of fixture.gates.values()) gate.release.resolve();

  fixture.gates.clear();

  await startServer({ cron: '* * * * * *' });

  await vi.waitFor(
    async () => expect(new Set((await effects('stop')).map(({ marker }) => marker)).size).toBe(15),
    { timeout: 20_000 },
  );
});

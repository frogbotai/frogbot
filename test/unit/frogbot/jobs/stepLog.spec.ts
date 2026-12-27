import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BasePayload, type Payload } from 'payload';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { sqliteAdapter } from '../../../../packages/db-sqlite/src/index.js';
import { buildConfig } from '../../../../packages/frogbot/src/config/build.js';
import { type FrogBot, initFrogBotFromPayload } from '../../../../packages/frogbot/src/frogbot.js';

type Client = { execute(...args: unknown[]): Promise<{ rows: Record<string, unknown>[] }> };

const items = Array.from({ length: 30 }, (_, index) => index);
const text = 'x'.repeat(1000);

let directory: string;
let frogbot: FrogBot;
let payload: Payload;
const calls: number[] = [];
let outputs: unknown;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'frogbot-step-log-'));

  const config = await buildConfig({
    secret: 'step-log-test-secret',
    db: sqliteAdapter({ client: { url: `file:${directory}/jobs.db` }, push: true }),
    typescript: { autoGenerate: false },
    admin: { importMap: { autoGenerate: false } },
    collections: [{ slug: 'users', auth: true, fields: [] }],
    jobs: {
      deleteJobOnComplete: false,
      workflows: [
        {
          slug: 'sync',
          handler: async ({ foreach }) => {
            outputs = await foreach('items', items, {
              key: (item) => item,
              retries: 1,
              task: ({ item }) => {
                calls.push(item);

                if (item === 20 && calls.filter((call) => call === 20).length === 1) {
                  throw new Error('item 20 failed');
                }

                return { output: { item, text } };
              },
            });
          },
        },
      ],
    },
  });

  payload = await new BasePayload().init({
    config: config._internal.payloadConfig,
    disableOnInit: true,
  });

  frogbot = await initFrogBotFromPayload(payload, config, { disableOnInit: true });
}, 30_000);

afterAll(async () => {
  await frogbot?.destroy();

  if (directory) await rm(directory, { recursive: true, force: true });
});

it('reads back only the new entry after each workflow step, and a retry replays the rest', async () => {
  const { client } = payload.db as unknown as { client: Client };
  const execute = client.execute.bind(client);
  let entriesRead = 0;

  client.execute = async (...args) => {
    const result = await execute(...args);

    entriesRead += JSON.stringify(result.rows).split(text).length - 1;

    return result;
  };

  const { id } = await payload.jobs.queue({
    workflow: 'sync' as never,
    input: {},
    overrideAccess: true,
  });

  await payload.jobs.runByID({ id, overrideAccess: true, silent: true });

  const firstRun = entriesRead;

  await payload.jobs.runByID({ id, overrideAccess: true, silent: true });

  expect(calls).toEqual([...items.slice(0, 21), ...items.slice(20)]);
  expect(outputs).toEqual(items.map((item) => ({ item, text })));
  expect(firstRun).toBeLessThan(items.length * 6);
  expect(entriesRead - firstRun).toBeLessThan(items.length * 8);
});

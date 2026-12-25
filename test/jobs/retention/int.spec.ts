import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';

import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed/index.js';

let booted: BootedFrogBot;

beforeAll(async () => {
  booted = await bootFrogBot(path.dirname(fileURLToPath(import.meta.url)), 'jobs-retention');
});

beforeEach(async () => {
  await clearAndSeed(booted.frogbot, 'empty');
});

afterAll(async () => {
  await booted?.shutdown();
});

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

const seed = (label: string, days: number, data: object = {}) =>
  booted.frogbot.create({
    collection: 'events',
    data: { label, happenedAt: daysAgo(days), ...data },
    overrideAccess: true,
  });

async function prune() {
  const { id } = await booted.frogbot.jobs.queue({
    task: 'frogbot-prune-events',
    input: {},
    overrideAccess: true,
  });

  await booted.frogbot.jobs.runByID({ id, overrideAccess: true, silent: true });

  return booted.payload.findByID({ collection: 'payload-jobs', id, overrideAccess: true });
}

async function labels() {
  const { docs } = await booted.frogbot.find({
    collection: 'events',
    overrideAccess: true,
    pagination: false,
    sort: 'label',
    trash: true,
  });

  return docs.map(({ label }) => label);
}

it('deletes every old record, in the trash or not, and carries on past those it cannot delete', async () => {
  await seed('stuck', 90);
  await seed('kept by a hook', 90);
  const { id: event } = await seed('kept by a report', 90);
  await booted.frogbot.create({ collection: 'reports', data: { event }, overrideAccess: true });
  await seed('thread', 80);
  await seed('reply', 80);
  await seed('trashed', 60, { deletedAt: daysAgo(1) });

  for (let index = 0; index < 120; index += 1) await seed(`old ${index}`, 40);

  await seed('recent', 29);

  const job = await prune();

  expect(await labels()).toEqual(['kept by a hook', 'kept by a report', 'recent', 'stuck']);
  expect(JSON.stringify(job)).toContain('Could not delete 3 old events records');
});

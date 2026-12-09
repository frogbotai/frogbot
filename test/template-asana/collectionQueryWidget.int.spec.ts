import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { FrogBotInstance } from 'frogbot';
import { ensureAutonumbers } from 'frogbot/test';
import type { Payload } from 'payload';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  pickRowFacts,
  rowSelect,
} from '../../packages/ui/src/admin/widgets/CollectionQuery/rows.js';
import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { filesDir, importsDir } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const system = { overrideAccess: true, depth: 0 };

type Doc = { id: number | string; [key: string]: unknown };

describe('asana dashboard My tasks rows', () => {
  let booted: BootedFrogBot;
  let frogbot: FrogBotInstance;
  let payload: Payload;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'template-asana-collection-query');
    frogbot = booted.frogbot;
    payload = booted.payload;
    await clearAndSeed(frogbot, 'empty');
    await ensureAutonumbers(frogbot);
  });

  afterAll(async () => {
    await booted.shutdown();
    await rm(filesDir, { recursive: true, force: true });
    await rm(importsDir, { recursive: true, force: true });
  });

  it('read only the row facts, so depth 1 populates only the chosen relationship', async () => {
    const create = async (args: object) => (await frogbot.create(args as never)) as Doc;
    const user = await create({
      collection: 'users',
      data: { email: 'rows@frogbot.local', password: 'frogbot-test', roles: ['admin'] },
      ...system,
    });

    const project = await create({
      collection: 'projects',
      data: { name: 'Website relaunch', key: 'WEB' },
      ...system,
    });

    const parent = await create({
      collection: 'tasks',
      data: { title: 'Parent', project: project.id, assignee: user.id },
      ...system,
    });

    await create({
      collection: 'tasks',
      data: { title: 'Board prep', project: project.id, assignee: user.id, parent: parent.id },
      ...system,
    });

    const tasks = payload.collections.tasks.config;
    const facts = pickRowFacts({
      fields: tasks.flattenedFields,
      names: ['project', 'status'],
      sortField: 'dueDate',
      titleField: 'title',
      views: [],
    });

    const { docs } = await payload.find({
      collection: 'tasks',
      depth: 1,
      overrideAccess: true,
      populate: { projects: { name: true } },
      select: rowSelect({
        facts,
        sortField: 'dueDate',
        titleField: 'title',
        useAsDone: 'completed',
      }),
      where: { title: { equals: 'Board prep' } },
    });

    const row = docs[0] as Record<string, unknown> | undefined;

    expect(row?.project).toMatchObject({ name: 'Website relaunch' });
    expect(row).toHaveProperty('completed');
    expect(row).not.toHaveProperty('assignee');
    expect(row).not.toHaveProperty('parent');
  });
});

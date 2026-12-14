import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { FROGBOT_QUEUE } from 'frogbot';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../../../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../../../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../../../__helpers/shared/clearAndSeed/index.js';
import { type Doc, type DriveUser, file, runJobs, signUp } from '../../shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

describe('Drive adopts old files when authorship is off', () => {
  let booted: BootedFrogBot;
  let ana: DriveUser;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'plugin-drive-adopt-anon');
  });

  afterAll(async () => {
    await booted.shutdown();
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
    ana = await signUp(booted, 'ana');
  });

  it('opens every ownerless old file to everyone signed in', async () => {
    const old = await file(booted, ana, { name: 'old.txt' });

    await booted.frogbot.db.updateOne({
      collection: 'files',
      id: old.id,
      data: { driveStamped: null, owner: null, name: null },
      returning: false,
    });

    await booted.frogbot.jobs.queue({
      task: 'drive-adopt',
      queue: FROGBOT_QUEUE,
      input: { collection: 'files' },
      overrideAccess: true,
    });

    await runJobs(booted);

    const after = (await booted.frogbot.db.findOne({
      collection: 'files',
      where: { id: { equals: old.id } },
    })) as Doc;

    expect(after.owner ?? null).toBeNull();
    expect(after.everyone).toBe('view');
    expect(after.name).toBe('old.txt');
  });
});

import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { FROGBOT_QUEUE } from 'frogbot';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../../../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../../../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../../../__helpers/shared/clearAndSeed/index.js';
import { type Doc, runJobs, signUp } from '../../shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

describe('Drive adopts old files whose createdBy points at another collection', () => {
  let booted: BootedFrogBot;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'plugin-drive-adopt-members');
  });

  afterAll(async () => {
    await booted.shutdown();
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
  });

  it('gives a file a member uploaded to the first user, not the user with the same id', async () => {
    const ana = await signUp(booted, 'ana');

    const member = await booted.frogbot.create({
      collection: 'members',
      data: { email: 'mo@frogbot.local', password: 'mo-password' },
      overrideAccess: true,
    });

    const old = (await booted.frogbot.db.create({
      collection: 'files',
      data: {
        filename: 'by-member.txt',
        mimeType: 'text/plain',
        filesize: 1,
        createdBy: member.id,
      },
    })) as Doc;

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

    expect({ owner: after.owner ?? null, everyone: after.everyone ?? null }).toEqual({
      owner: ana.id,
      everyone: null,
    });
  });
});

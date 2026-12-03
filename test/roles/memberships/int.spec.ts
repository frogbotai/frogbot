import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { getRoles } from '@frogbotai/plugin-roles';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed/index.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

describe('roles from a memberships collection', () => {
  let booted: BootedFrogBot;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'roles-memberships');
  });

  afterAll(async () => {
    await booted?.shutdown();
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
  });

  async function userWith(email: string, roles: string[]) {
    const user = await booted.frogbot.create({
      collection: 'users',
      data: { email, password: 'frogbot-test-password' },
      overrideAccess: true,
    });

    for (const role of roles) {
      await booted.frogbot.create({
        collection: 'memberships',
        data: { user: user.id, role },
        overrideAccess: true,
      });
    }

    return user;
  }

  it('resolves roles with the docs resolver and guards access with allow()', async () => {
    const finance = await userWith('finance@frogbot.local', ['member', 'finance']);
    const member = await userWith('member@frogbot.local', ['member']);

    await booted.frogbot.create({
      collection: 'ledgers',
      data: { title: 'Q4' },
      overrideAccess: true,
    });

    const financeReq = await booted.frogbot.createRequest({ user: finance });
    const memberReq = await booted.frogbot.createRequest({ user: member });

    expect((await getRoles(financeReq)).sort()).toEqual(['finance', 'member']);
    expect(await getRoles(memberReq)).toEqual(['member']);

    const { docs } = await booted.frogbot.find({
      collection: 'ledgers',
      req: financeReq,
      overrideAccess: false,
    });

    expect(docs).toHaveLength(1);
    await expect(
      booted.frogbot.find({ collection: 'ledgers', req: memberReq, overrideAccess: false }),
    ).rejects.toThrow();
  });
});

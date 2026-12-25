import { rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import type { CollectionConfig, FrogBotInstance, ToolCtx } from 'frogbot';
import { FrogBot } from 'frogbot/test';
import { recordTools } from 'frogbot/tools';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { toolChangeData } from '../../packages/frogbot/dist/chat/turn/changes.js';
import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';

const databasePath = fileURLToPath(new URL('./changeLocale.db', import.meta.url));

const Users: CollectionConfig = {
  slug: 'locale-users',
  auth: true,
  access: openAccess,
  fields: [],
};

const Deals: CollectionConfig = {
  slug: 'locale-deals',
  admin: { useAsTitle: 'title' },
  access: openAccess,
  fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'stage', type: 'text' },
    { name: 'summary', type: 'text', localized: true },
  ],
};

const updateDeals = recordTools({ collections: ['locale-deals'] })[7];

describe('update_records changes in a second locale', () => {
  let frogbot: FrogBotInstance;

  beforeAll(async () => {
    await rm(databasePath, { force: true });

    frogbot = await new FrogBot().init({
      config: await buildTestConfig({
        collections: [Users, Deals],
        localization: { locales: ['en', 'fr'], defaultLocale: 'en', fallback: true },
        db: sqliteAdapter({ client: { url: `file:${databasePath}` }, transactionOptions: {} }),
      }),
    });
  });

  afterAll(async () => {
    await frogbot?.destroy();
    await rm(databasePath, { force: true });
  });

  it('does not report a fallback value as a change', async () => {
    const user = await frogbot.create({
      collection: 'locale-users',
      data: { email: 'locale@frogbot.test', password: 'frogbot-test' },
      overrideAccess: true,
    });

    const deal = await frogbot.create({
      collection: 'locale-deals',
      data: { title: 'Harbor', stage: 'one', summary: 'English summary' },
      locale: 'en',
      overrideAccess: true,
    });

    const req = await frogbot.createRequest({
      user: { ...user, collection: 'locale-users' },
      locale: 'fr',
      fallbackLocale: 'en',
    });

    const callCtx: ToolCtx = { req, agent: { slug: 'a', runId: 'r' }, overrideAccess: false };
    const input = { collection: 'locale-deals' as const, id: deal.id, data: { stage: 'two' } };
    const result = await updateDeals.execute(input, callCtx);
    const [change] = await updateDeals.changes!(result, callCtx, input);
    const part = await toolChangeData({ ctx: callCtx, toolCallId: 'c', change });

    expect(req.locale).toBe('fr');
    expect(result.docs[0]?.changed).toEqual({ stage: 'two' });
    expect(part?.fields.map(({ path }) => path)).toEqual(['stage']);
  });
});

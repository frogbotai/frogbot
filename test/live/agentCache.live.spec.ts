import { rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { buildConfig, type FrogBotInstance } from 'frogbot';
import { FrogBot, resetFrogBotCache } from 'frogbot/test';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { describeLive } from './live.js';

const KEYS = ['AWS_BEARER_TOKEN_BEDROCK'] as const;

const MODEL = 'bedrock/us.anthropic.claude-haiku-5-5';

const HANDBOOK = Array.from(
  { length: 320 },
  (_, index) =>
    `Rule ${index + 1}: the ${['north', 'south', 'east', 'west'][index % 4]} pond keeper logs visitor ${index * 7} before feeding ${['koi', 'frogs', 'newts', 'ducks'][index % 4]}.`,
).join('\n');

const sqlitePath = fileURLToPath(new URL('./agent-cache.live.db', import.meta.url));

describeLive('live agent prompt cache: Bedrock', { keys: KEYS }, () => {
  let frogbot: FrogBotInstance;

  beforeAll(async () => {
    const config = await buildConfig({
      secret: 'frogbot-live-agent-cache',
      db: sqliteAdapter({ client: { url: `file:${sqlitePath}` } }),
      typescript: { autoGenerate: false },
      admin: { importMap: { autoGenerate: false } },
      collections: [{ slug: 'users', auth: true, fields: [] }],
      ai: {
        providers: {
          bedrock: {
            apiKey: process.env.AWS_BEARER_TOKEN_BEDROCK!,
            region: process.env.AWS_REGION ?? 'us-east-1',
          },
        },
      },
      agents: [
        {
          slug: 'keeper',
          model: MODEL,
          instructions: `You are the FrogBot pond assistant. Follow the handbook exactly. Reply in one short sentence.\n\n${HANDBOOK}`,
        },
      ],
    });

    resetFrogBotCache();
    frogbot = await new FrogBot().init({ config });
  });

  afterAll(async () => {
    await frogbot?.destroy();
    resetFrogBotCache();

    await Promise.all(
      ['', '-shm', '-wal'].map((suffix) => rm(`${sqlitePath}${suffix}`, { force: true })),
    );
  });

  it('reads the second turn of a chat from cache', async () => {
    const user = await frogbot.create({
      collection: 'users',
      data: { email: 'keeper@frogbot.local', password: 'frogbot-live-password' },
      overrideAccess: true,
    });

    const req = await frogbot.createRequest({ user: { ...user, collection: 'users' } });

    await frogbot.agents.keeper.generate({ req, prompt: 'Who feeds the koi?' });

    const { docs } = await frogbot.find({
      collection: 'chats',
      sort: '-createdAt',
      limit: 1,
      overrideAccess: true,
    });

    const second = await frogbot.agents.keeper.generate({
      req,
      prompt: 'And who feeds the newts?',
      chatId: docs[0].id,
    });

    expect(second.totalUsage.inputTokenDetails.cacheReadTokens ?? 0).toBeGreaterThan(0);
  });
});

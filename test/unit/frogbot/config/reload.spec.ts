import type { CollectionConfig, Payload, PayloadRequest, SanitizedConfig } from 'payload';
import { describe, expect, it, vi } from 'vitest';

import { buildConfig } from '../../../../packages/frogbot/src/config/build.js';
import type { FrogBotSanitizedConfig } from '../../../../packages/frogbot/src/config/sanitized.js';
import type { FrogBot } from '../../../../packages/frogbot/src/frogbot.js';
import {
  getFrogBotInstanceEntry,
  registerFrogBotInstance,
} from '../../../../packages/frogbot/src/instanceRegistry.js';

const MIGRATIONS = 'payload-migrations';

type AccessFunction = (args: { req: PayloadRequest }) => unknown;

const user = { id: 1, collection: 'users' };

const build = () =>
  buildConfig({
    secret: 'test-secret',
    db: { defaultIDType: 'number' } as never,
    collections: [
      { slug: 'users', auth: true, fields: [] },
      { slug: 'media', upload: true, fields: [] },
      {
        slug: 'posts',
        access: { read: () => true, delete: () => false },
        trash: true,
        versions: { drafts: true },
        fields: [{ name: 'title', type: 'text' }],
      },
    ],
  });

const migrationsOf = ({ collections }: SanitizedConfig) =>
  collections.find(({ slug }) => slug === MIGRATIONS);

async function rebuild(first: FrogBotSanitizedConfig, reloads: number) {
  let last = first;

  for (let reload = 0; reload < reloads; reload += 1) last = await build();

  return last;
}

async function runAccess(config: FrogBotSanitizedConfig, signedIn: object | null) {
  const payloadConfig = await config._internal.payloadConfig;
  const collections = Object.fromEntries(
    payloadConfig.collections.map((collection) => [collection.slug, { config: collection }]),
  );

  const payload = { collections, config: payloadConfig } as unknown as Payload;
  const refresh = vi.fn(() => Promise.resolve());
  const answers: Record<string, unknown> = {};

  registerFrogBotInstance(payload, { config } as unknown as FrogBot, config, refresh);

  for (const { slug, access } of payloadConfig.collections) {
    for (const [operation, fn] of Object.entries(access as CollectionConfig['access'] & object)) {
      if (typeof fn !== 'function') continue;

      const req = { context: {}, payload, user: signedIn } as PayloadRequest;

      answers[`${slug}.${operation}`] = await (fn as AccessFunction)({ req });
    }
  }

  return { answers, refreshes: refresh.mock.calls.length, entry: getFrogBotInstanceEntry(payload) };
}

describe('building the config again, as a hot reload does', () => {
  it.each([1, 100])(
    'keeps the access answers and the latest config after %i reloads',
    async (reloads) => {
      const first = await build();
      const signedIn = await runAccess(first, user);
      const signedOut = await runAccess(first, null);
      const last = await rebuild(first, reloads);

      expect(migrationsOf(await last._internal.payloadConfig)).toBe(
        migrationsOf(await first._internal.payloadConfig),
      );
      expect(signedIn.answers[`${MIGRATIONS}.read`]).toBe(true);
      expect(signedOut.answers[`${MIGRATIONS}.read`]).toBe(false);

      for (const [signedInUser, before] of [
        [user, signedIn],
        [null, signedOut],
      ] as const) {
        const after = await runAccess(last, signedInUser);

        expect(after.answers).toEqual(before.answers);
        expect(after.refreshes).toBe(0);
        expect(after.entry?.config).toBe(last);
      }
    },
    60_000,
  );
});

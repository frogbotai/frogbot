import { mongooseAdapter } from '@frogbotai/db-mongodb';
import type { FrogBotConfig } from 'frogbot';
import { buildConfig } from 'frogbot';
import { describe, expect, it } from 'vitest';

describe('config — buildConfig validation', () => {
  const validBase: FrogBotConfig = {
    secret: 'test-secret',
    db: mongooseAdapter({ url: 'mongodb://localhost:27017/x' }),
    collections: [{ slug: 'users', auth: true, fields: [] }],
  };

  describe('required fields', () => {
    it('missing `secret` is rejected with [frogbot] error', async () => {
      const bad = { ...validBase, secret: '' } as unknown as FrogBotConfig;

      await expect(buildConfig(bad)).rejects.toThrow(/\[frogbot\]/);
    });

    it('missing `db` is rejected', async () => {
      const bad = { ...validBase, db: undefined } as unknown as FrogBotConfig;

      await expect(buildConfig(bad)).rejects.toThrow(/\[frogbot\]/);
    });

    it('non-array `collections` is rejected', async () => {
      const bad = { ...validBase, collections: 'oops' } as unknown as FrogBotConfig;

      await expect(buildConfig(bad)).rejects.toThrow(/\[frogbot\]/);
    });
  });

  describe('forbidden keys', () => {
    it('`globals` is rejected with a descriptive error', async () => {
      const bad = {
        ...validBase,
        globals: [{ slug: 'site', fields: [] }],
      } as unknown as FrogBotConfig;

      await expect(buildConfig(bad)).rejects.toThrow(/\[frogbot\].*globals/i);
    });
  });

  describe('valid configs', () => {
    it('minimal valid config sanitizes without error', async () => {
      const sanitized = await buildConfig(validBase);

      expect(sanitized.collections).toBeDefined();
      expect(sanitized.collections.length).toBeGreaterThan(0);
    });

    it('missing optional fields (admin) do not fail validation', async () => {
      const config: FrogBotConfig = { ...validBase };
      const sanitized = await buildConfig(config);

      expect(sanitized).toBeDefined();
    });
  });

  describe('collection views', () => {
    const withTasks = (views: unknown[]): FrogBotConfig => ({
      ...validBase,
      collections: [
        ...validBase.collections,
        {
          slug: 'tasks',
          fields: [
            { name: 'title', type: 'text' },
            { name: 'status', type: 'select', options: ['todo', 'done'] },
          ],
          admin: { views: views as never },
        },
      ],
    });

    it('opens the list at 50 records, over Payload’s own default of 10', async () => {
      const sanitized = await buildConfig(withTasks([{ type: 'list' }]));
      const payloadConfig = await sanitized._internal.payloadConfig;
      const tasks = payloadConfig.collections.find(({ slug }) => slug === 'tasks');

      expect(tasks?.admin.pagination?.defaultLimit).toBe(50);
    });

    it('rejects a misspelled view key in development, naming the closest one', async () => {
      await expect(
        buildConfig(withTasks([{ type: 'list' }, { type: 'board', gropBy: 'status' }])),
      ).rejects.toThrow('has an unknown key "gropBy". Did you mean "groupBy"?');
    });
  });
});

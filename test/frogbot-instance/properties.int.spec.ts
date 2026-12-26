import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';

const dirname = path.dirname(fileURLToPath(import.meta.url));

describe('frogbot-instance: Properties', () => {
  let booted: BootedFrogBot;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname);
  });

  afterAll(async () => {
    await booted.shutdown();
  });

  describe('config', () => {
    it('contains the expected collection slugs', () => {
      const slugs = booted.frogbot.config.collections.map((c) => c.slug);

      expect(slugs).toContain('posts');
      expect(slugs).toContain('users');
    });
  });

  describe('secret', () => {
    it('is the string from config', () => {
      const { secret } = booted.frogbot;

      expect(typeof secret).toBe('string');
      expect(secret.length).toBeGreaterThanOrEqual(32);
    });
  });
});

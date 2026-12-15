import { describe, expect, it } from 'vitest';

import { buildConfig } from '../../../../packages/frogbot/src/config/build.js';
import type { FrogBotConfig } from '../../../../packages/frogbot/src/config/types.js';
import { getPayloadConfig } from '../../../../packages/frogbot/src/exports/internal.js';

const translations = async (i18n?: FrogBotConfig['i18n']) => {
  const config = await buildConfig({
    secret: 'test-secret',
    db: { defaultIDType: 'number', init: () => ({}) },
    typescript: { autoGenerate: false },
    i18n,
    collections: [{ slug: 'users', auth: true, fields: [] }],
  });

  return (await getPayloadConfig(config)).i18n.translations as Record<
    string,
    Record<string, Record<string, string>>
  >;
};

describe('bulk delete confirmation', () => {
  it('says a delete that skips the trash is permanent', async () => {
    const { en } = await translations();

    for (const key of ['aboutToDeleteCount_one', 'aboutToDeleteCount_other']) {
      expect(en.general[key]).toBe(
        "You are about to permanently delete {{count}} {{label}}. This can't be undone.",
      );
    }
  });

  it("lets the app's own wording win", async () => {
    const { en } = await translations({
      translations: { en: { general: { aboutToDeleteCount_other: 'Mine' } } },
    });

    expect(en.general.aboutToDeleteCount_other).toBe('Mine');
    expect(en.general.payloadSettings).toBe('FrogBot Settings');
  });

  it.each(['aboutToDeleteCount', 'aboutToDeleteCount_other'])(
    "keeps the app's %s for any count, with none of FrogBot's plural forms left to win",
    async (key) => {
      const { en } = await translations({ translations: { en: { general: { [key]: 'Mine' } } } });

      expect(en.general[key]).toBe('Mine');

      for (const own of Object.keys(en.general).filter((name) =>
        name.startsWith('aboutToDeleteCount'),
      )) {
        expect(en.general[own]).not.toContain('permanently');
      }
    },
  );
});

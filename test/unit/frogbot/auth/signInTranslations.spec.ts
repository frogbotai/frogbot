import { describe, expect, it } from 'vitest';

import { buildConfig } from '../../../../packages/frogbot/src/config/build.js';
import type { FrogBotConfig } from '../../../../packages/frogbot/src/config/types.js';
import { getPayloadConfig } from '../../../../packages/frogbot/src/exports/internal.js';

const language = (dateFNSKey: string) => ({ dateFNSKey, translations: {} }) as never;

const translations = async (i18n: FrogBotConfig['i18n']) => {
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

describe('sign-in strings in every admin language', () => {
  it('gives a second admin language the English text, since Payload shows a missing key as the key', async () => {
    const { de, en } = await translations({
      supportedLanguages: { en: language('en-US'), de: language('de') },
    });

    expect(de.frogbot.continueWith).toBe('Continue with {{label}}');
    expect(de.frogbot.signInSignUpClosed).toBe(en.frogbot.signInSignUpClosed);
  });

  it("lets the app's own translation for a language win", async () => {
    const { fr, en } = await translations({
      supportedLanguages: { en: language('en-US'), fr: language('fr') },
      translations: { fr: { frogbot: { or: 'ou' } }, en: { general: { payloadSettings: 'Mine' } } },
    });

    expect(fr.frogbot.or).toBe('ou');
    expect(fr.frogbot.back).toBe('Back');
    expect(fr.general).toBeUndefined();
    expect(en.general.payloadSettings).toBe('Mine');
    expect(en.upload.pasteURL).toBe('Paste link');
  });
});

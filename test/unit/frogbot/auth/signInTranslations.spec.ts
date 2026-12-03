import { initI18n } from '@payloadcms/translations';
import { de } from '@payloadcms/translations/languages/de';
import { en } from '@payloadcms/translations/languages/en';
import { fr } from '@payloadcms/translations/languages/fr';
import { describe, expect, it } from 'vitest';

import { buildConfig } from '../../../../packages/frogbot/src/config/build.js';
import type { FrogBotConfig } from '../../../../packages/frogbot/src/config/types.js';
import { getPayloadConfig } from '../../../../packages/frogbot/src/exports/internal.js';

const translate = async (language: string, i18n: FrogBotConfig['i18n']) => {
  const config = await buildConfig({
    secret: 'test-secret',
    db: { defaultIDType: 'number', init: () => ({}) },
    typescript: { autoGenerate: false },
    i18n,
    collections: [{ slug: 'users', auth: true, fields: [] }],
  });

  const payloadConfig = await getPayloadConfig(config);
  const { t } = await initI18n({ config: payloadConfig.i18n, context: 'client', language });

  return (key: string, vars?: Record<string, unknown>) => t(key as Parameters<typeof t>[0], vars);
};

describe('sign-in strings in every admin language', () => {
  it('gives a second admin language the English text instead of the raw key', async () => {
    const t = await translate('de', { supportedLanguages: { en, de } });

    expect(t('frogbot:continueWith', { label: 'Okta' })).toBe('Continue with Okta');
    expect(t('frogbot:signInSignUpClosed')).toBe(
      "This app doesn't let new people sign up. Ask an admin to add you.",
    );
  });

  it("lets the app's own translation for a language win", async () => {
    const t = await translate('fr', {
      supportedLanguages: { en, fr },
      translations: { fr: { frogbot: { or: 'ou' } } },
    });

    expect(t('frogbot:or')).toBe('ou');
    expect(t('frogbot:back')).toBe('Back');
  });
});

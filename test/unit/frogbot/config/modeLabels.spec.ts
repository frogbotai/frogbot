import type * as PayloadModule from 'payload';
import { describe, expect, it, vi } from 'vitest';

import type { FrogBotConfig } from '../../../../packages/frogbot/src/config/types.js';
import { getModeLabels } from '../../../../packages/ui/src/admin/views/Calendar/data.js';

vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof PayloadModule>()),
  buildConfig: vi.fn((config: Record<string, unknown>) =>
    Promise.resolve({ globals: [], ...config }),
  ),
  handleEndpoints: vi.fn(),
}));

const { sanitize } = await import('../../../../packages/frogbot/src/config/sanitize.js');

type Tables = Record<string, Record<string, Record<string, string>>>;

async function labelsFor(language: string, i18n: Record<string, unknown>) {
  const config = {
    secret: 'test-secret',
    db: {} as FrogBotConfig['db'],
    collections: [{ slug: 'users', auth: true, fields: [{ name: 'name', type: 'text' }] }],
    i18n,
  } as unknown as FrogBotConfig;

  const payloadConfig = (await sanitize(config)._internal.payloadConfig) as unknown as {
    i18n: { translations: Tables };
  };

  const table = payloadConfig.i18n.translations[language];
  const t = (key: string) => {
    const [group, name] = key.split(':');

    return table?.[group]?.[name] ?? key;
  };

  return getModeLabels(t);
}

describe('mode button labels by admin language', () => {
  it('translates them in a supported language with no app strings', async () => {
    expect(await labelsFor('de', { supportedLanguages: { de: {} } })).toMatchObject({
      day: 'Tag',
      month: 'Monat',
      quarter: 'Quartal',
      week: 'Woche',
    });
    expect(await labelsFor('zh-TW', { supportedLanguages: { 'zh-TW': {} } })).toMatchObject({
      day: '日',
      month: '月',
      quarter: '季度',
      week: '週',
    });
    expect(await labelsFor('rs-latin', { supportedLanguages: { 'rs-latin': {} } })).toMatchObject({
      day: 'Dan',
      month: 'Mesec',
      quarter: 'Kvartal',
      week: 'Nedelja',
    });
  });

  it('keeps English and lets the app override a language', async () => {
    expect(await labelsFor('en', {})).toMatchObject({
      day: 'Day',
      month: 'Month',
      quarter: 'Quarter',
      week: 'Week',
    });
    expect(
      await labelsFor('fr', {
        supportedLanguages: { fr: {} },
        translations: { fr: { frogbot: { modeWeek: 'Sem.' } } },
      }),
    ).toMatchObject({ day: 'Jour', month: 'Mois', quarter: 'Trimestre', week: 'Sem.' });
  });

  it('falls back to English for a language FrogBot has no strings for', async () => {
    expect(await labelsFor('xx', { supportedLanguages: { xx: {} } })).toMatchObject({
      day: 'Day',
      month: 'Month',
      quarter: 'Quarter',
      week: 'Week',
    });
  });
});

import { initI18n } from '@payloadcms/translations';
import { de } from '@payloadcms/translations/languages/de';
import { en } from '@payloadcms/translations/languages/en';
import { describe, expect, it } from 'vitest';

import { createLabelFor } from '../../../../../packages/ui/src/admin/views/createLabel.js';

const i18n = (language: 'de' | 'en') =>
  initI18n({
    config: { fallbackLanguage: 'en', supportedLanguages: { de, en } },
    context: 'client',
    language,
  });

describe('createLabelFor', () => {
  it('names the record in English sentence case', async () => {
    expect(
      createLabelFor({ labels: { plural: 'Tasks', singular: 'Task' } }, await i18n('en')),
    ).toBe('New task');
    expect(
      createLabelFor({ labels: { plural: 'Contacts', singular: 'Contact' } }, await i18n('en')),
    ).toBe('New contact');
  });

  it("uses the locale's own words and the localized singular label", async () => {
    expect(
      createLabelFor(
        {
          labels: {
            plural: { de: 'Aufgaben', en: 'Tasks' },
            singular: { de: 'Aufgabe', en: 'Task' },
          },
        },
        await i18n('de'),
      ),
    ).toBe('Neu Aufgabe');
  });
});

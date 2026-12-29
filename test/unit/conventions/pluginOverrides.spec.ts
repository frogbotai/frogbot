import type { CollectionConfig, CollectionOverrides, FrogBotConfig, Plugin } from 'frogbot';
import { describe, expect, it } from 'vitest';

import { flattenTopLevelFields } from '../../../packages/frogbot/src/seams/config.js';
import { aiCapturePlugin } from '../../../packages/plugins/plugin-ai-capture/src/index.js';
import { aiPolicyPlugin } from '../../../packages/plugins/plugin-ai-policy/src/index.js';
import { apiKeysPlugin } from '../../../packages/plugins/plugin-api-keys/src/index.js';
import { auditLogPlugin } from '../../../packages/plugins/plugin-audit-log/src/index.js';
import { commentsPlugin } from '../../../packages/plugins/plugin-comments/src/index.js';
import { deepResearchPlugin } from '../../../packages/plugins/plugin-deep-research/src/index.js';
import { drivePlugin } from '../../../packages/plugins/plugin-drive/src/index.js';
import { formsPlugin } from '../../../packages/plugins/plugin-forms/src/index.js';
import { mentionsPlugin } from '../../../packages/plugins/plugin-mentions/src/index.js';
import { notificationsPlugin } from '../../../packages/plugins/plugin-notifications/src/index.js';

type Case = [
  slug: string,
  option: string,
  plugin: (overrides?: Omit<CollectionOverrides, 'slug'>) => Plugin,
];

const search = () => Promise.resolve([]);

const cases: Case[] = [
  ['ai-captures', 'overrides', (overrides) => aiCapturePlugin({ overrides })],
  [
    'plugin-ai-policy-spend',
    'spendOverrides',
    (spendOverrides) => aiPolicyPlugin({ spendOverrides }),
  ],
  ['api-keys', 'overrides', (overrides) => apiKeysPlugin({ overrides })],
  ['audit-logs', 'overrides', (overrides) => auditLogPlugin({ overrides })],
  ['comments', 'overrides', (overrides) => commentsPlugin({ collections: ['leads'], overrides })],
  ['deep-research-runs', 'overrides', (overrides) => deepResearchPlugin({ search, overrides })],
  ['drive-marks', 'markOverrides', (markOverrides) => drivePlugin({ markOverrides })],
  [
    'forms',
    'formOverrides',
    (formOverrides) => formsPlugin({ collections: ['leads'], formOverrides }),
  ],
  [
    'form-links',
    'formLinkOverrides',
    (formLinkOverrides) => formsPlugin({ collections: ['leads'], formLinkOverrides }),
  ],
  [
    'form-stats',
    'formStatOverrides',
    (formStatOverrides) =>
      formsPlugin({ collections: ['leads'], analytics: true, formStatOverrides }),
  ],
  ['mentions', 'overrides', (overrides) => mentionsPlugin({ overrides })],
  ['notifications', 'overrides', (overrides) => notificationsPlugin({ overrides })],
];

async function collection(plugin: Plugin, slug: string): Promise<CollectionConfig> {
  const { collections } = await plugin({
    secret: 'test',
    db: {} as FrogBotConfig['db'],
    ai: { defaultModel: 'anthropic/claude-haiku-4-5', providers: { anthropic: {} } },
    editor: {} as FrogBotConfig['editor'],
    collections: [
      { slug: 'users', auth: true, fields: [] },
      { slug: 'files', file: true, upload: true, fields: [] },
      { slug: 'leads', fields: [{ name: 'notes', type: 'richText' }] },
    ],
  });

  return collections.find((entry) => entry.slug === slug)!;
}

const names = ({ fields }: CollectionConfig) =>
  flattenTopLevelFields(fields).flatMap((field) =>
    'name' in field && field.name ? [field.name] : [],
  );

describe.each(cases)('the %s collection', (slug, option, plugin) => {
  it(`takes ${option} over its defaults`, async () => {
    const defaults = await collection(plugin(), slug);
    const read = () => false;

    const changed = await collection(
      plugin({
        access: { read },
        admin: { group: 'Mine' },
        custom: { mine: true },
        defaultSort: '-updatedAt',
        fields: ({ defaultFields }) => [...defaultFields, { name: 'team', type: 'text' }],
      }),
      slug,
    );

    expect(Object.keys(changed.access!)).toEqual(
      expect.arrayContaining(Object.keys(defaults.access!)),
    );
    expect(changed.access?.read).toBe(read);
    expect(changed.admin).toMatchObject({ group: 'Mine' });
    expect(Object.keys(changed.admin!)).toEqual(
      expect.arrayContaining(Object.keys(defaults.admin!)),
    );
    expect(changed.custom).toEqual({ ...defaults.custom, mine: true });
    expect(changed.defaultSort).toBe('-updatedAt');
    expect(names(changed)).toEqual([...names(defaults), 'team']);
  });

  it(`refuses ${option}.fields that drops a field the plugin writes`, async () => {
    const [dropped] = names(await collection(plugin(), slug));

    await expect(
      collection(plugin({ fields: ({ defaultFields }) => defaultFields.slice(1) }), slug),
    ).rejects.toThrow(`${option}.fields must keep '${dropped}'.`);
  });
});

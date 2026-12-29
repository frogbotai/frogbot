import type { CollectionConfig, CollectionOverrides, Field } from 'frogbot';
import { overrideFields } from 'frogbot/internal';

import { readAccess } from './access.js';
import { backfillEndpoint } from './backfill.js';

export const defaultMentionsSlug = 'mentions';

type CollectionOptions = {
  commentsSlug?: string;
  overrides: CollectionOverrides;
  sources: string[];
  targets: string[];
};

const never = () => false;

function defaultFields({ commentsSlug, sources, targets }: CollectionOptions): Field[] {
  return [
    {
      name: 'source',
      type: 'relationship',
      relationTo: sources,
      required: true,
      index: true,
      admin: { readOnly: true, description: 'The record whose text mentions the target.' },
    },
    ...(commentsSlug
      ? [
          {
            name: 'comment',
            type: 'relationship',
            relationTo: commentsSlug,
            index: true,
            admin: {
              readOnly: true,
              description: 'The comment on the source, when the mention is in one.',
            },
          } satisfies Field,
        ]
      : []),
    { name: 'fieldPath', type: 'text', required: true, admin: { readOnly: true } },
    { name: 'locale', type: 'text', admin: { readOnly: true } },
    { name: 'chipId', type: 'text', required: true, index: true, admin: { readOnly: true } },
    {
      name: 'key',
      type: 'text',
      required: true,
      unique: true,
      admin: {
        hidden: true,
        description: 'One row per chip, locale, source and comment.',
      },
    },
    {
      name: 'target',
      type: 'relationship',
      relationTo: targets,
      index: true,
      admin: { readOnly: true },
    },
    { name: 'agent', type: 'text', index: true, admin: { readOnly: true } },
    { name: 'excerpt', type: 'textarea', admin: { readOnly: true } },
    {
      name: 'removed',
      type: 'checkbox',
      defaultValue: false,
      index: true,
      admin: { hidden: true },
    },
    {
      name: 'trashed',
      type: 'checkbox',
      defaultValue: false,
      index: true,
      admin: { hidden: true },
    },
  ];
}

export function createMentionsCollection(options: CollectionOptions): CollectionConfig {
  const { fields, ...overrides } = options.overrides;
  const slug = overrides.slug ?? defaultMentionsSlug;

  return {
    versions: false,
    disableDuplicate: true,
    ...overrides,
    slug,
    custom: { frogbot: { internal: true }, ...overrides.custom },
    labels: { singular: 'Mention', plural: 'Mentions', ...overrides.labels },
    admin: {
      icon: 'at',
      description: 'Where each record and agent is mentioned. Written by rich text saves.',
      views: [
        {
          type: 'list',
          defaultFields: ['source', 'target', 'agent', 'excerpt', 'createdBy', 'createdAt'],
          components: { menuItems: ['@frogbotai/plugin-mentions/client#BackfillMenuItem'] },
        },
      ],
      ...overrides.admin,
    },
    access: {
      read: readAccess(options.sources, slug),
      create: never,
      update: never,
      delete: never,
      ...overrides.access,
    },
    endpoints: [backfillEndpoint(), ...(overrides.endpoints || [])],
    fields: overrideFields({
      option: '[plugin-mentions] overrides',
      defaultFields: defaultFields(options),
      fields,
    }),
  };
}

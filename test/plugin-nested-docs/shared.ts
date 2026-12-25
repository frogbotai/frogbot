import type { NestedDocsPluginOptions } from '@frogbotai/plugin-nested-docs';
import type { CollectionConfig, Field } from 'frogbot';

import { openAccess } from '../__helpers/shared/buildTestConfig.js';

type Doc = Record<string, unknown>;

export const pagesSlug = 'pages';
export const sectionsSlug = 'sections';

export const suites = {
  [pagesSlug]: { breadcrumbs: 'breadcrumbs', parent: 'parent', drafts: false },
  [sectionsSlug]: { breadcrumbs: 'trail', parent: 'under', drafts: true },
} as const;

export type SuiteSlug = keyof typeof suites;

export const alwaysResaves = (slug: SuiteSlug) => `${slug}-always-resaves`;

const text = (name: string, props: Partial<Field> = {}): Field =>
  ({ name, type: 'text', ...props }) as Field;

const shared: Field[] = [
  { name: 'seq', type: 'number' },
  text('body'),
  text('code', { validate: (value: unknown) => value !== 'invalid' || 'Invalid code' }),
];

export const pages = (slug: string): CollectionConfig => ({
  slug,
  access: openAccess,
  admin: { useAsTitle: 'title' },
  fields: [
    ...shared,
    text('title'),
    text('slug', {
      hooks: {
        beforeChange: [
          ({ data, value }) =>
            typeof data?.title === 'string' ? data.title.toLowerCase().replaceAll(' ', '-') : value,
        ],
      },
    }),
  ],
});

export const sections = (slug: string): CollectionConfig => ({
  slug,
  access: openAccess,
  versions: { drafts: { autosave: true }, maxPerDoc: 0 },
  fields: [
    ...shared,
    text('title', { localized: true }),
    text('badge'),
    text('slug'),
    { name: 'under', type: 'relationship', relationTo: slug },
    {
      name: 'trail',
      type: 'array',
      localized: true,
      fields: [{ name: 'doc', type: 'relationship', relationTo: slug }, text('url'), text('label')],
    },
  ],
});

const generateURL = (docs: Doc[]) => docs.map(({ slug }) => `/${slug ?? ''}`).join('');

export const pagesOptions = (slug: string): NestedDocsPluginOptions => ({
  collections: [slug],
  generateURL,
});

export const sectionsOptions = (slug: string): NestedDocsPluginOptions => ({
  collections: [slug],
  breadcrumbsFieldSlug: 'trail',
  parentFieldSlug: 'under',
  generateLabel: (_docs, { badge, title }) => [title, badge].filter(Boolean).join(' '),
  generateURL,
});

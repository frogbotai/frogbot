import { createRequire } from 'node:module';

import { nestedDocsPlugin } from '@frogbotai/plugin-nested-docs';
import { wrapPayloadPlugin } from 'frogbot/internal';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import {
  alwaysResaves,
  hookedPages,
  hookedPagesSlug,
  pages,
  pagesOptions,
  pagesSlug,
  sections,
  sectionsOptions,
  sectionsSlug,
} from './shared.js';

const upstream = createRequire(
  new URL('../../packages/plugins/plugin-nested-docs/package.json', import.meta.url),
)('@payloadcms/plugin-nested-docs') as {
  nestedDocsPlugin: (
    options: ReturnType<typeof pagesOptions>,
  ) => Parameters<typeof wrapPayloadPlugin>[0];
};

export default buildTestConfig({
  localization: { defaultLocale: 'en', fallback: true, locales: ['en', 'de'] },
  collections: [
    { slug: 'users', auth: true, access: openAccess, fields: [] },
    pages(pagesSlug),
    pages(alwaysResaves(pagesSlug)),
    hookedPages(hookedPagesSlug),
    sections(sectionsSlug),
    sections(alwaysResaves(sectionsSlug)),
  ],
  plugins: [
    nestedDocsPlugin(pagesOptions(pagesSlug)),
    nestedDocsPlugin({ collections: [hookedPagesSlug] }),
    nestedDocsPlugin(sectionsOptions(sectionsSlug)),
    wrapPayloadPlugin(upstream.nestedDocsPlugin(pagesOptions(alwaysResaves(pagesSlug)))),
    wrapPayloadPlugin(upstream.nestedDocsPlugin(sectionsOptions(alwaysResaves(sectionsSlug)))),
  ],
});

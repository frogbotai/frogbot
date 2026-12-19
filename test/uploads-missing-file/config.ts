import path from 'node:path';

import type { CollectionConfig, StorageAdapter } from 'frogbot';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import {
  adaptedSlug,
  adapterBody,
  localSlug,
  mixedSlug,
  uploadsRoot,
  usersSlug,
} from './shared.js';

const Users: CollectionConfig = {
  slug: usersSlug,
  auth: true,
  access: openAccess,
  fields: [{ name: 'name', type: 'text' }],
};

const upload = (slug: string): CollectionConfig => ({
  slug,
  upload: { staticDir: path.join(uploadsRoot, slug) },
  access: openAccess,
  fields: [{ name: 'alt', type: 'text' }],
});

const adapted: Record<string, boolean> = { [adaptedSlug]: true, [mixedSlug]: false };

const stubStorage: StorageAdapter = {
  collections: {},
  init: () => ({
    name: 'stub',
    collections: Object.keys(adapted),
    init: (config) => ({
      ...config,
      collections: (config.collections ?? []).map((collection) =>
        collection.slug in adapted && typeof collection.upload === 'object'
          ? {
              ...collection,
              upload: {
                ...collection.upload,
                disableLocalStorage: adapted[collection.slug],
                handlers: [
                  ...(collection.upload.handlers ?? []),
                  () => new Response(adapterBody, { status: 200 }),
                ],
              },
            }
          : collection,
      ),
    }),
  }),
};

export default await buildTestConfig({
  collections: [Users, upload(localSlug), upload(adaptedSlug), upload(mixedSlug)],
  storage: [stubStorage],
});

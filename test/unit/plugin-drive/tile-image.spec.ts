import type { FrogBotRequest } from 'frogbot';
import { expect, it } from 'vitest';

import { browseEndpoint } from '../../../packages/plugins/plugin-drive/src/endpoints/browse.js';
import type { DriveRuntime } from '../../../packages/plugins/plugin-drive/src/runtime.js';
import type { DriveBrowseResult } from '../../../packages/plugins/plugin-drive/src/types.js';

const runtime = {
  filesSlug: 'files',
  folderField: '_h_folders',
  foldersSlug: 'folders',
} as DriveRuntime;

const files = [
  { id: 1, mimeType: 'image/jpeg', name: 'Beach', url: '/api/files/file/beach.jpg' },
  { id: 2, mimeType: 'application/pdf', name: 'Plan', url: '/api/files/file/plan.pdf' },
];

const req = {
  frogbot: {
    collections: {},
    find: ({ collection }: { collection: string }) =>
      Promise.resolve({ docs: collection === 'files' ? files : [] }),
  },
  method: 'GET',
  payload: {
    config: {
      routes: { api: '/api' },
      serverURL: '',
      upload: { transformers: [{ slug: 'sharp' }] },
    },
  },
  searchParams: new URLSearchParams(),
  user: { id: 1 },
} as unknown as FrogBotRequest;

it('lists photos with a small copy in the shape of the tile, and other files as they are', async () => {
  const response = await browseEndpoint(runtime).handler(req);
  const { items } = (await response.json()) as DriveBrowseResult;

  expect(items.map(({ url }) => url)).toEqual([
    '/api/files/file/beach.jpg?width=640&height=360',
    '/api/files/file/plan.pdf',
  ]);
});

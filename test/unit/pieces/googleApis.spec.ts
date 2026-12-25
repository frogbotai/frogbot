import { createRequire } from 'node:module';

import { expect, it, vi } from 'vitest';

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

vi.mock(
  '@frogbotai/piece-google',
  () => import('../../../packages/pieces/piece-google/src/index.js'),
);

const GOOGLE_API = /[\\/](?:googleapis[\\/]build[\\/]src[\\/]apis|@googleapis)[\\/]([^\\/]+)[\\/]/;

it('loads only the Google APIs the pieces use', async () => {
  await Promise.all([
    import('../../../packages/pieces/piece-gmail/src/index.js'),
    import('../../../packages/pieces/piece-google-calendar/src/index.js'),
    import('../../../packages/pieces/piece-google-drive/src/index.js'),
    import('../../../packages/pieces/piece-google-sheets/src/index.js'),
  ]);

  const files = Object.keys(createRequire(import.meta.url).cache);
  const loaded = new Set(files.flatMap((file) => GOOGLE_API.exec(file)?.[1] ?? []));

  expect([...loaded].sort()).toEqual(['calendar', 'drive', 'gmail', 'sheets']);
});

import type { FrogBotRequest } from 'frogbot';
import { describe, expect, it } from 'vitest';

import { type DriveRuntime, loadItem } from '../../../packages/plugins/plugin-drive/src/runtime.js';

const runtime = { filesSlug: 'files', foldersSlug: 'folders' } as DriveRuntime;

describe('loadItem', () => {
  it('passes on a database failure instead of reading it as a missing item', async () => {
    const req = {
      frogbot: { findByID: () => Promise.reject(new Error('connection refused')) },
    } as unknown as FrogBotRequest;

    await expect(loadItem(runtime, req, { kind: 'folder', id: 1 })).rejects.toThrow(
      'connection refused',
    );
  });
});

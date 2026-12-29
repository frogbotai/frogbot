import { describe, expect, it } from 'vitest';

import { toDriveEntry } from '../../../packages/plugins/plugin-drive/src/entry.js';

const file = { id: 1, mimeType: 'image/jpeg', name: 'Beach', url: '/api/files/file/beach.jpg' };

describe('toDriveEntry', () => {
  it("draws a file from its thumbnail, and from the file itself when there isn't one", () => {
    const thumbnailURL = '/api/files/file/beach-480x360.webp';

    expect(toDriveEntry('file', { ...file, thumbnailURL }, 'folder').url).toBe(thumbnailURL);
    expect(toDriveEntry('file', { ...file, thumbnailURL: null }, 'folder').url).toBe(file.url);
  });
});

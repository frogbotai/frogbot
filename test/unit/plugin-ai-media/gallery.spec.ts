import type { ClientTool } from 'frogbot';
import { describe, expect, it } from 'vitest';

import { mediaGallery } from '../../../packages/plugins/plugin-ai-media/src/index.js';

const chooseMedia = mediaGallery.tools?.[0] as ClientTool;

const filesResult = [
  { collection: 'files', id: 7, alt: 'A frog', pointer: 'file:7' },
  { collection: 'files', id: 8, alt: 'A frog', pointer: 'file:8' },
];

const many = Array.from({ length: 9 }, (_, i) => ({
  collection: 'frogbot-chat-assets',
  id: i + 1,
  alt: `Candidate ${i + 1}`,
  pointer: `asset:${i + 1}`,
}));

describe('gallery and choose_media take media tool files as returned', () => {
  it('a gallery accepts files saved to the files collection with their `file:<id>` pointer', () => {
    expect(mediaGallery.content.safeParse({ items: filesResult }).success).toBe(true);
  });

  it('choose_media accepts the same files with their `file:<id>` pointer', () => {
    expect(chooseMedia.inputSchema.safeParse({ items: filesResult }).success).toBe(true);
  });

  it('sets no cap on candidates or on the question, as `question` does', () => {
    expect(mediaGallery.content.safeParse({ items: many }).success).toBe(true);
    expect(
      chooseMedia.inputSchema.safeParse({ question: 'Which one? '.repeat(30), items: many })
        .success,
    ).toBe(true);
  });

  it('refuses a pointer no media tool returns', () => {
    const items = [filesResult[0], { ...filesResult[1], pointer: 'https://example.com/a.png' }];

    expect(mediaGallery.content.safeParse({ items }).success).toBe(false);
  });
});

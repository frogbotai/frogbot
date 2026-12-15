import { describe, expect, it } from 'vitest';

import { mediaFilename } from '../../../packages/plugins/plugin-ai-media/src/files.js';
import { aiMediaPlugin, imageTools } from '../../../packages/plugins/plugin-ai-media/src/index.js';

type Config = Parameters<ReturnType<typeof aiMediaPlugin>>[0];

function configWith(collections: Record<string, unknown>[], destination: string): Config {
  return {
    collections,
    agents: [
      {
        slug: 'designer',
        tools: imageTools({
          models: ['xai/grok-imagine-image'],
          destination: { collection: destination },
        }),
      },
    ],
  } as never;
}

describe('aiMediaPlugin', () => {
  it('refuses a destination that is not an upload collection', async () => {
    const config = configWith([{ slug: 'posts', fields: [] }], 'posts');

    await expect(async () => aiMediaPlugin()(config)).rejects.toThrow(
      '[plugin-ai-media] agent "designer" saves media to "posts", which isn\'t an upload collection.',
    );
  });

  it('refuses a destination that is not a collection', async () => {
    await expect(async () => aiMediaPlugin()(configWith([], 'media'))).rejects.toThrow(
      'saves media to "media", which isn\'t a collection.',
    );
  });

  it('registers the chat card for an upload destination', async () => {
    const config = await aiMediaPlugin()(
      configWith([{ slug: 'media', upload: true, fields: [] }], 'media'),
    );

    expect(config.admin).toMatchObject({
      dependencies: {
        '@frogbotai/plugin-ai-media/client#MediaCard': {
          path: '@frogbotai/plugin-ai-media/client#MediaCard',
          type: 'component',
        },
      },
    });
  });
});

describe('imageTools', () => {
  it('needs a model', () => {
    expect(() => imageTools({ models: [] as never })).toThrow(
      '[plugin-ai-media] imageTools needs at least one model in `models`.',
    );
  });

  it('offers only the listed models, the first by default', () => {
    const [tool] = imageTools({ models: ['xai/grok-imagine-image', 'google/gemini-3-pro-image'] });

    expect(tool.slug).toBe('generate_image');
    expect(tool.inputSchema.safeParse({ prompt: 'p', alt: 'a', model: 'x/y' }).success).toBe(false);
    expect(
      tool.inputSchema.safeParse({ prompt: 'p', alt: 'a', model: 'google/gemini-3-pro-image' })
        .success,
    ).toBe(true);
    expect(tool.approval).toBeUndefined();
  });

  it('passes access and approval through', () => {
    const access = () => true;
    const [tool] = imageTools({ models: ['xai/grok-imagine-image'], access, approval: 'ask' });

    expect(tool).toMatchObject({ access, approval: 'ask' });
  });
});

describe('mediaFilename', () => {
  it.each([
    ['A frog on a leaf', 'image/png', 0, 1, 'a-frog-on-a-leaf.png'],
    ['A frog on a leaf', 'image/jpeg', 1, 2, 'a-frog-on-a-leaf-2.jpg'],
    ['Café crème!', 'image/webp', 0, 1, 'cafe-creme.webp'],
    ['???', 'image/png', 0, 1, 'image.png'],
  ])('names %s (%s) %i of %i as %s', (alt, mimeType, index, count, expected) => {
    expect(mediaFilename(alt, mimeType, index, count)).toBe(expected);
  });
});

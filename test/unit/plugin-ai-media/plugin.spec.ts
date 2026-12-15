import { describe, expect, it } from 'vitest';

import { mediaFilename } from '../../../packages/plugins/plugin-ai-media/src/files.js';
import {
  aiMediaPlugin,
  cancelVideoTool,
  generateVideoTool,
  imageTools,
  videoStatusTool,
  videoTools,
} from '../../../packages/plugins/plugin-ai-media/src/index.js';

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

  it('accepts an upload destination and leaves the config as it was', async () => {
    const input = configWith([{ slug: 'media', upload: true, fields: [] }], 'media');
    const config = await aiMediaPlugin()(input);

    expect(config.admin).toEqual(input.admin);
    expect(config.collections).toEqual(input.collections);
  });
});

describe('aiMediaPlugin with video tools', () => {
  it('registers the video job, its endpoints and its card, and checks a video destination', async () => {
    const base = {
      collections: [{ slug: 'posts', fields: [] }],
      agents: [
        {
          slug: 'director',
          tools: videoTools({
            models: ['xai/grok-imagine-video'],
            destination: { collection: 'posts' },
          }),
        },
      ],
    } as never;

    await expect(async () => aiMediaPlugin()(base)).rejects.toThrow(
      'agent "director" saves media to "posts", which isn\'t an upload collection.',
    );

    const config = await aiMediaPlugin()(
      configWith([{ slug: 'media', upload: true, fields: [] }], 'media'),
    );

    expect(config.jobs?.workflows?.map((workflow) => workflow.slug)).toEqual(['ai-media-video']);
    expect(config.endpoints?.map((endpoint) => `${endpoint.method} ${endpoint.path}`)).toEqual([
      'get /ai-media/videos/:id',
      'post /ai-media/videos/:id/cancel',
    ]);
    expect(config.admin).toMatchObject({
      dependencies: { '@frogbotai/plugin-ai-media/client#VideoCard': { type: 'component' } },
    });
  });
});

describe('videoTools', () => {
  const models = ['xai/grok-imagine-video'] as const;

  it('returns start, status and cancel, each also on its own', () => {
    expect(videoTools({ models }).map((tool) => tool.slug)).toEqual([
      'generate_video',
      'video_status',
      'cancel_video',
    ]);
    expect(generateVideoTool({ models }).slug).toBe('generate_video');
    expect(videoStatusTool({ models }).slug).toBe('video_status');
    expect(cancelVideoTool({ models }).slug).toBe('cancel_video');
  });

  it('needs a model, and offers only the listed ones', () => {
    expect(() => videoTools({ models: [] as never })).toThrow(
      '[plugin-ai-media] generateVideoTool needs at least one model in `models`.',
    );

    const [tool] = videoTools({ models });

    expect(tool.inputSchema.safeParse({ prompt: 'p', alt: 'a', model: 'x/y' }).success).toBe(false);
    expect(
      tool.inputSchema.safeParse({ prompt: 'p', alt: 'a', aspectRatio: '16:9', duration: 4 })
        .success,
    ).toBe(true);
  });

  it('runs at once by default and passes access and approval through', () => {
    const access = () => true;

    expect(videoTools({ models })[0].approval).toBeUndefined();
    expect(videoTools({ models, access, approval: 'ask' })).toEqual([
      expect.objectContaining({ access, approval: 'ask' }),
      expect.objectContaining({ access, approval: 'ask' }),
      expect.objectContaining({ access, approval: 'ask' }),
    ]);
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
    ['A frog jumping', 'video/mp4', 0, 1, 'a-frog-jumping.mp4'],
    ['???', 'video/mp4', 0, 1, 'video.mp4'],
  ])('names %s (%s) %i of %i as %s', (alt, mimeType, index, count, expected) => {
    expect(mediaFilename(alt, mimeType, index, count)).toBe(expected);
  });
});

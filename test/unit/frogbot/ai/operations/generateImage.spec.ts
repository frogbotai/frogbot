import type { ImageModelV4CallOptions } from '@ai-sdk/provider';
import { MockImageModelV4 } from 'ai/test';
import { describe, expect, it, vi } from 'vitest';

import { generateImageOperation } from '../../../../../packages/frogbot/src/ai/operations/generateImage.js';

function setup() {
  const calls: ImageModelV4CallOptions[] = [];
  const model = new MockImageModelV4({
    doGenerate: (options) => {
      calls.push(options);

      return Promise.resolve({
        images: [Buffer.from('png').toString('base64')],
        warnings: [],
        response: { timestamp: new Date(0), modelId: 'mock', headers: undefined },
      });
    },
  });

  const op = {
    start: vi.fn(() => Promise.resolve()),
    finish: vi.fn(() => Promise.resolve()),
    imageModel: () => model,
  };

  const deps = {
    gateway: { operation: () => op },
    config: { routers: {}, access: {} },
    logger: {},
  };

  return { calls, deps: deps as never };
}

describe('generateImageOperation', () => {
  it('passes aspectRatio and seed to the model', async () => {
    const { calls, deps } = setup();

    await generateImageOperation(deps, {
      model: 'openai/gpt-image-1' as never,
      prompt: 'A wide frog',
      aspectRatio: '16:9',
      seed: 7,
    });

    expect(calls[0]).toMatchObject({ aspectRatio: '16:9', seed: 7, prompt: 'A wide frog' });
  });

  it('passes input images to the model as files', async () => {
    const { calls, deps } = setup();
    const image = new Uint8Array([137, 80, 78, 71]);

    await generateImageOperation(deps, {
      model: 'openai/gpt-image-1' as never,
      prompt: { text: 'Make it blue', images: [image] },
    });

    expect(calls[0].prompt).toBe('Make it blue');
    expect(calls[0].files).toHaveLength(1);
  });
});

import type { EmbeddingModelV3, ImageModelV4 } from '@ai-sdk/provider';
import { embed, generateImage } from 'ai';
import { describe, expect, it, vi } from 'vitest';

import {
  type ModelHookOptions,
  withEmbeddingModelHooks,
  withImageModelHooks,
} from '../../../packages/gateway/src/modelHooks.js';

const PNG = 'iVBORw0KGgo=';

function trackHooks(operation: ModelHookOptions['operation']) {
  const seen: unknown[] = [];

  const options: ModelHookOptions = {
    model: 'openai/m',
    operation,
    provider: 'openai',
    hooks: {
      beforeUpstream: [
        ({ headers, phase }) => {
          headers.set('x-team', 'growth');
          seen.push(phase);
        },
      ],
      afterUpstream: [({ phase, usage }) => void seen.push([phase, usage])],
      afterError: [
        ({ error, failedPhase, phase }) =>
          void seen.push([phase, failedPhase, (error as Error).message]),
      ],
    },
  };

  return { options, seen };
}

function embeddingModel(doEmbed: EmbeddingModelV3['doEmbed']): EmbeddingModelV3 {
  return {
    specificationVersion: 'v3',
    provider: 'mock',
    modelId: 'embed',
    maxEmbeddingsPerCall: 1,
    supportsParallelCalls: false,
    doEmbed,
  };
}

function imageModel(doGenerate: ImageModelV4['doGenerate']): ImageModelV4 {
  return {
    specificationVersion: 'v4',
    provider: 'mock',
    modelId: 'image',
    maxImagesPerCall: 1,
    doGenerate,
  };
}

describe('embedding model hooks', () => {
  it('run around the call of an older V3 model, and can add a header', async () => {
    const { options, seen } = trackHooks('embeddings');
    const doEmbed = vi.fn<EmbeddingModelV3['doEmbed']>().mockResolvedValue({
      embeddings: [[1, 2]],
      usage: { tokens: 3 },
      warnings: [],
    });

    const { embedding } = await embed({
      model: withEmbeddingModelHooks(embeddingModel(doEmbed), options),
      value: 'A frog',
    });

    expect(embedding).toEqual([1, 2]);
    expect(doEmbed.mock.calls[0][0].headers).toMatchObject({ 'x-team': 'growth' });

    expect(seen).toEqual([
      'beforeUpstream',
      ['afterUpstream', { inputTokens: 3, outputTokens: 0, totalTokens: 3 }],
    ]);
  });

  it('report a failed call', async () => {
    const { options, seen } = trackHooks('embeddings');
    const model = embeddingModel(() => Promise.reject(new Error('down')));

    await expect(
      embed({ model: withEmbeddingModelHooks(model, options), value: 'A frog', maxRetries: 0 }),
    ).rejects.toThrow('down');

    expect(seen).toEqual(['beforeUpstream', ['afterError', 'upstream', 'down']]);
  });
});

describe('image model hooks', () => {
  it('run once for each call the images are split into', async () => {
    const { options, seen } = trackHooks('images');
    const model = imageModel(() =>
      Promise.resolve({
        images: [PNG],
        response: { timestamp: new Date(0), modelId: 'image', headers: undefined },
        usage: { inputTokens: 2, outputTokens: 5, totalTokens: 7 },
        warnings: [],
      }),
    );

    const { images } = await generateImage({
      model: withImageModelHooks(model, options),
      n: 2,
      prompt: 'A frog',
    });

    expect(images).toHaveLength(2);
    expect(seen.filter((entry) => entry === 'beforeUpstream')).toHaveLength(2);

    expect(seen).toContainEqual([
      'afterUpstream',
      expect.objectContaining({ inputTokens: 2, outputTokens: 5, totalTokens: 7 }),
    ]);
  });

  it('report a failed call', async () => {
    const { options, seen } = trackHooks('images');
    const model = imageModel(() => Promise.reject(new Error('down')));

    await expect(
      generateImage({
        model: withImageModelHooks(model, options),
        prompt: 'A frog',
        maxRetries: 0,
      }),
    ).rejects.toThrow('down');

    expect(seen).toEqual(['beforeUpstream', ['afterError', 'upstream', 'down']]);
  });
});

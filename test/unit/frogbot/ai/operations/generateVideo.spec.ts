import type { Experimental_VideoModelV4CallOptions } from '@ai-sdk/provider';
import { MockVideoModelV4 } from 'ai/test';
import { describe, expect, it, vi } from 'vitest';

import { generateVideoOperation } from '../../../../../packages/frogbot/src/ai/operations/generateVideo.js';
import {
  getVideoStatusOperation,
  startVideoOperation,
} from '../../../../../packages/frogbot/src/ai/operations/generateVideo.js';

const response = { timestamp: new Date(0), modelId: 'mock', headers: undefined };

function setup(status: Awaited<ReturnType<NonNullable<MockVideoModelV4['doStatus']>>>) {
  const calls: Experimental_VideoModelV4CallOptions[] = [];
  const operations: unknown[] = [];
  const model = new MockVideoModelV4({
    doGenerate: (options) => {
      calls.push(options);

      return Promise.resolve({
        videos: [{ type: 'base64', data: 'dmlkZW8=', mediaType: 'video/mp4' }],
        warnings: [],
        response,
      });
    },
    doStart: (options) => {
      calls.push(options);

      return Promise.resolve({ operation: { id: 'op-1' }, warnings: [], response });
    },
    doStatus: ({ operation }) => {
      operations.push(operation);

      return Promise.resolve(status);
    },
  });

  const op = {
    start: vi.fn(() => Promise.resolve()),
    finish: vi.fn(() => Promise.resolve()),
    videoModel: () => model,
  };

  const deps = {
    gateway: { operation: () => op },
    config: { routers: {}, access: {} },
    logger: {},
  };

  return { calls, deps: deps as never, op, operations };
}

const pending = { status: 'pending' as const, response };

describe('generateVideoOperation', () => {
  it('passes aspectRatio, duration and references to the model', async () => {
    const { calls, deps } = setup(pending);
    const reference = new Uint8Array([137, 80, 78, 71]);

    await generateVideoOperation(deps, {
      model: 'google/veo-3' as never,
      prompt: 'A frog jumps',
      aspectRatio: '16:9',
      duration: 4,
      seed: 3,
      generateAudio: false,
      inputReferences: [{ data: reference, mediaType: 'image/png' }],
    });

    expect(calls[0]).toMatchObject({
      prompt: 'A frog jumps',
      aspectRatio: '16:9',
      duration: 4,
      seed: 3,
      generateAudio: false,
    });
    expect(calls[0].inputReferences).toHaveLength(1);
  });
});

describe('startVideoOperation', () => {
  it('starts the video once, with its options, inside one metered operation', async () => {
    const { calls, deps, op } = setup(pending);

    const started = await startVideoOperation(deps, {
      model: 'google/veo-3' as never,
      prompt: 'A frog jumps',
      aspectRatio: '9:16',
      duration: 6,
    });

    expect(started).toEqual({ operation: { id: 'op-1' }, warnings: [] });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ aspectRatio: '9:16', duration: 6 });
    expect(op.start).toHaveBeenCalledOnce();
    expect(op.finish).toHaveBeenCalledOnce();
  });
});

describe('getVideoStatusOperation', () => {
  it('passes the operation through and reports a pending video', async () => {
    const { deps, op, operations } = setup(pending);

    await expect(
      getVideoStatusOperation(deps, { model: 'google/veo-3' as never, operation: { id: 'op-1' } }),
    ).resolves.toEqual({ status: 'pending' });
    expect(operations).toEqual([{ id: 'op-1' }]);
    expect(op.start).not.toHaveBeenCalled();
  });

  it('returns a finished video as bytes', async () => {
    const { deps } = setup({
      status: 'completed',
      videos: [{ type: 'base64', data: 'dmlkZW8=', mediaType: 'video/mp4' }],
      warnings: [],
      response,
    });

    const result = await getVideoStatusOperation(deps, {
      model: 'google/veo-3' as never,
      operation: { id: 'op-1' },
    });

    expect(result).toMatchObject({ status: 'completed', videos: [{ mediaType: 'video/mp4' }] });

    const [video] = (result as Extract<typeof result, { status: 'completed' }>).videos;

    expect(Buffer.from(video.uint8Array).toString('utf8')).toBe('video');
  });

  it("returns the provider's message for a failed video", async () => {
    const { deps } = setup({ status: 'error', error: 'Prompt was refused', response });

    await expect(
      getVideoStatusOperation(deps, { model: 'google/veo-3' as never, operation: { id: 'op-1' } }),
    ).resolves.toEqual({ status: 'error', error: 'Prompt was refused' });
  });
});

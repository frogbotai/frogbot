import { MockVideoModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';

import { withVideoModelHooks } from '../../../packages/gateway/src/modelHooks.js';

const response = { timestamp: new Date(0), modelId: 'veo', headers: undefined };

function hooked(model: MockVideoModelV4) {
  const phases: string[] = [];

  const wrapped = withVideoModelHooks(model, {
    model: 'google/veo',
    operation: 'videos',
    provider: 'google',
    hooks: {
      beforeUpstream: [(args) => void phases.push(args.phase)],
      afterUpstream: [(args) => void phases.push(args.phase)],
    },
  });

  return { phases, wrapped };
}

describe('video model hooks', () => {
  it('run around a start, the paid call, and not around a status check', async () => {
    const { phases, wrapped } = hooked(
      new MockVideoModelV4({
        doStart: () => Promise.resolve({ operation: 'op-1', warnings: [], response }),
        doStatus: () => Promise.resolve({ status: 'pending', response }),
      }),
    );

    await wrapped.doStart?.({ prompt: 'A frog', n: 1 } as never);

    expect(phases).toEqual(['beforeUpstream', 'afterUpstream']);

    await wrapped.doStatus?.({ operation: 'op-1' });

    expect(phases).toHaveLength(2);
  });

  it('leave doStart unset on a model without one, so the SDK can tell', () => {
    const blocking = {
      specificationVersion: 'v4',
      provider: 'mock',
      modelId: 'veo',
      maxVideosPerCall: 1,
      doGenerate: () => Promise.reject(new Error('unused')),
    } as unknown as MockVideoModelV4;

    expect(hooked(blocking).wrapped.doStart).toBeUndefined();
  });
});

import { describe, expect, it } from 'vitest';

import { resolveAzureModelId } from '../../../../../packages/gateway/src/providers/azure/canonical.js';

describe('resolveAzureModelId', () => {
  it('maps known model names', () => {
    expect(resolveAzureModelId('gpt-4o')).toBe('gpt-4o');
    expect(resolveAzureModelId('o3')).toBe('o3');
    expect(resolveAzureModelId('o4-mini')).toBe('o4-mini');
  });

  it('passes through custom deployment names unchanged', () => {
    expect(resolveAzureModelId('my-custom-deployment')).toBe('my-custom-deployment');
    expect(resolveAzureModelId('production-gpt4o-v2')).toBe('production-gpt4o-v2');
  });
});

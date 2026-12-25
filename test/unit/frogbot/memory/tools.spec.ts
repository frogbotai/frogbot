import { describe, expect, it } from 'vitest';

import { memoryErrors } from '../../../../packages/frogbot/src/errors/catalogFeatures.js';

describe('memory tools', () => {
  it('points a full pinned scope at memory_update', () => {
    expect(memoryErrors['memory.pinned-budget'].hint).toContain('memory_update');
  });
});

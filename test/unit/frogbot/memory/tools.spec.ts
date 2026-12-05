import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { memoryErrors } from '../../../../packages/frogbot/src/errors/catalogFeatures.js';
import * as memoryExports from '../../../../packages/frogbot/src/exports/memory.js';
import { memoryTools } from '../../../../packages/frogbot/src/memory/tools.js';

function scopeDescription(slug: string): string | undefined {
  const schema = memoryTools.find((tool) => tool.slug === slug)?.inputSchema as
    z.ZodObject<Record<string, z.ZodType>> | undefined;

  return schema?.shape.scope?.description;
}

describe('memory tools', () => {
  it('tells the model to copy the scope from the memory line for update and forget', () => {
    expect(scopeDescription('memory_update')).toContain('`team` in `- [17] (team)');
    expect(scopeDescription('memory_forget')).toContain('`team` in `- [17] (team)');
  });

  it('points a full pinned scope at memory_update', () => {
    expect(memoryErrors['memory.pinned-budget'].hint).toContain('memory_update');
  });

  it('exports the pinned budget counter for custom adapters', () => {
    expect(memoryExports.pinnedTokens('me', [])).toBeGreaterThan(0);
    expect(memoryExports.pinnedWithinBudget('me', [])).toEqual([]);
  });
});

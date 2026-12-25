import { describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';

import { toAISDKTools } from '../../../../packages/frogbot/src/agents/tools.js';
import { memoryErrors } from '../../../../packages/frogbot/src/errors/catalogFeatures.js';
import * as memoryExports from '../../../../packages/frogbot/src/exports/memory.js';
import { databaseMemory } from '../../../../packages/frogbot/src/memory/database/adapter.js';
import {
  markMemoryAgentRun,
  memoryRun,
} from '../../../../packages/frogbot/src/memory/run-context.js';
import { memoryTools } from '../../../../packages/frogbot/src/memory/tools.js';
import type { FrogBotRequest } from '../../../../packages/frogbot/src/types/request.js';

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

  it("saves to the agent's own scope from a tool call in its run", async () => {
    const save = vi.fn((args: object) => Promise.resolve({ id: '1', pinned: false, ...args }));
    const req = {
      frogbot: { config: { memory: databaseMemory(), chat: { enabled: false } }, memory: { save } },
    } as unknown as FrogBotRequest;

    await toAISDKTools(memoryTools).memory_save.execute!(
      { text: 'Ships on Friday.', scope: 'agent' },
      {
        toolCallId: 'call-1',
        messages: [],
        context: {
          req,
          agent: markMemoryAgentRun({ slug: 'support', runId: 'run-1' }),
          overrideAccess: false,
        },
      },
    );

    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ scope: 'agent', agent: 'support', overrideAccess: true }),
    );
  });

  it.each([
    {
      agent: { ...markMemoryAgentRun({ slug: 'support' }), slug: 'billing' },
      name: 'a marked run copied to another agent',
    },
    { agent: { runId: 'run-1' }, name: 'an unmarked agent without a slug' },
  ])('does not treat $name as an own run', async ({ agent }) => {
    const req = {
      frogbot: { config: { memory: databaseMemory() } },
    } as unknown as FrogBotRequest;

    const { callArgs } = await memoryRun({ req, agent: agent as never, overrideAccess: false });

    expect(callArgs).toEqual({ req, overrideAccess: false });
  });
});

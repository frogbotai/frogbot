import { jsonSchema, tool, type UIMessage } from 'ai';
import { describe, expect, it } from 'vitest';

import type { AgentGenerateResult } from '../../../../packages/frogbot/src/agents/types.js';
import { generateMessage } from '../../../../packages/frogbot/src/chat/generateMessage.js';

describe('generateMessage', () => {
  it('converts multi-step generated content into a persisted UI message', async () => {
    const originalMessages: UIMessage[] = [
      { id: 'user-1', role: 'user', parts: [{ type: 'text', text: 'Hello' }] },
    ];

    const result = {
      finishReason: 'stop',
      rawFinishReason: 'stop',
      totalUsage: { inputTokens: 3, outputTokens: 2, totalTokens: 5 },
      steps: [
        {
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'lookup',
              input: { query: 'frog' },
            },
            {
              type: 'tool-result',
              toolCallId: 'call-1',
              toolName: 'lookup',
              input: { query: 'frog' },
              output: 'found',
            },
          ],
          usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
        },
        {
          content: [{ type: 'text', text: 'Found it' }],
          usage: { inputTokens: 2, outputTokens: 1, totalTokens: 3 },
        },
      ],
    } as unknown as AgentGenerateResult;

    const message = await generateMessage({
      result,
      originalMessages,
      tools: { lookup: tool({ inputSchema: jsonSchema({ type: 'object' }) }) },
      model: 'openai/test',
    });

    expect(message.role).toBe('assistant');
    expect(message.parts).toEqual([
      { type: 'step-start' },
      {
        type: 'tool-lookup',
        toolCallId: 'call-1',
        state: 'output-available',
        input: { query: 'frog' },
        output: 'found',
      },
      { type: 'step-start' },
      { type: 'text', text: 'Found it', state: 'done' },
    ]);
    expect(message.metadata).toEqual({
      finishReason: 'stop',
      usage: expect.objectContaining({
        totalTokens: 5,
        lastStepInputTokens: 2,
        model: 'openai/test',
        provider: 'openai',
      }),
    });
  });
});

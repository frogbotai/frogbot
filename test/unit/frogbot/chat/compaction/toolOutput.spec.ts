import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  type ProviderPrompt,
  shortenToolText,
  smallerToolPrompt,
} from '../../../../../packages/frogbot/src/chat/compaction/toolOutput.js';
import type { AnyTool, Tool } from '../../../../../packages/frogbot/src/tools/types.js';

const server: Tool = {
  slug: 'report',
  description: 'Run a report.',
  inputSchema: z.object({}),
  execute: () => 'Result',
};

const whole: Tool = { ...server, slug: 'whole', maxOutput: false };

const tools: AnyTool[] = [
  server,
  whole,
  {
    slug: 'client',
    client: { kind: 'answer' },
    description: 'Choose a report.',
    inputSchema: z.object({}),
    outputSchema: z.string(),
  },
];

const long = `start-${'x'.repeat(2_000)}-end`;
const providerOptions = { example: { cached: true } };
const text = { type: 'text', value: long, providerOptions } as const;

type ToolPart = Extract<ProviderPrompt[number], { role: 'tool' }>['content'][number];

type Result = Extract<ToolPart, { type: 'tool-result' }>;

function result(toolCallId: string, output: Result['output'] = text, toolName = 'report'): Result {
  return { type: 'tool-result', toolName, toolCallId, output, providerOptions };
}

describe('smallerToolPrompt', () => {
  it('keeps tool text in its role with the original metadata, calls and files intact', () => {
    const file = {
      type: 'file',
      data: { type: 'data', data: 'YWJj' },
      mediaType: 'application/pdf',
    } as const;

    const first = result('first');
    const second = result('second', {
      type: 'content',
      value: [{ type: 'text', text: long, providerOptions }, file],
    });

    const prompt: ProviderPrompt = [
      { role: 'system', content: 'System instructions.' },
      { role: 'user', content: [{ type: 'text', text: long }] },
      {
        role: 'assistant',
        content: [first, second].map(({ toolCallId }) => ({
          type: 'tool-call',
          toolCallId,
          toolName: 'report',
          input: { prompt: long },
        })),
      },
      { role: 'tool', content: [first, second], providerOptions },
    ];

    const original = structuredClone(prompt);
    const shortened = shortenToolText(long);

    expect(shortened).toContain('[Tool output shortened]');
    expect(smallerToolPrompt(prompt, tools)).toEqual({
      calls: new Set(['first', 'second']),
      prompt: [
        ...prompt.slice(0, 3),
        {
          role: 'tool',
          providerOptions,
          content: [
            result('first', { ...text, value: shortened }),
            result('second', {
              type: 'content',
              value: [{ type: 'text', text: shortened, providerOptions }, file],
            }),
          ],
        },
      ],
    });
    expect(prompt).toEqual(original);
  });

  it('declines to retry when nothing in the prompt can be shortened', () => {
    const prompt: ProviderPrompt = [
      { role: 'assistant', content: [result('provider')] },
      {
        role: 'tool',
        content: [
          result('uncapped', text, 'whole'),
          result('answer', text, 'client'),
          result('other', text, 'external'),
          result('short', { type: 'text', value: 'Done.' }),
          result('data', { type: 'json', value: { output: long } }),
          result('error', { type: 'error-text', value: long }),
          result('error-data', { type: 'error-json', value: { error: long } }),
          result('denied', { type: 'execution-denied', reason: long }),
          { type: 'tool-approval-response', approvalId: 'deny', approved: false, reason: long },
        ],
      },
    ];

    expect(smallerToolPrompt(prompt, tools)).toBeUndefined();
  });

  it('leaves new calls whole after a previous rejection', () => {
    const prompt: ProviderPrompt = [{ role: 'tool', content: [result('later')] }];

    expect(smallerToolPrompt(prompt, tools, new Set(['earlier']))).toBeUndefined();
  });

  it('does not split a surrogate pair at either end of the omission', () => {
    const output = shortenToolText('🟩'.repeat(2_000));

    expect(output.length).toBeLessThanOrEqual(1_250);
    expect(output.isWellFormed()).toBe(true);
  });
});

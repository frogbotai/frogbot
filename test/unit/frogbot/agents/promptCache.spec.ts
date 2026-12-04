import type { ModelMessage } from 'ai';
import { describe, expect, it } from 'vitest';

import { cacheTtl } from '../../../../packages/frogbot/src/agents/promptCache.js';

type ProviderOptions = NonNullable<ModelMessage['providerOptions']>;

const hour = { type: 'ephemeral', ttl: '1h' };

const text = (providerOptions: ProviderOptions): ModelMessage => ({
  role: 'user',
  content: [{ type: 'text', text: 'A long reference document.', providerOptions }],
});

const toolResult = (output: Record<string, unknown>): ModelMessage =>
  ({
    role: 'tool',
    content: [{ type: 'tool-result', toolCallId: 'call-1', toolName: 'read', output }],
  }) as ModelMessage;

const ask: ModelMessage = { role: 'user', content: 'Summarize it.' };

describe('cacheTtl', () => {
  it.each([
    ['anthropic.cacheControl', text({ anthropic: { cacheControl: hour } })],
    ['anthropic.cache_control', text({ anthropic: { cache_control: hour } })],
    ['bedrock.cachePoint', text({ bedrock: { cachePoint: { type: 'default', ttl: '1h' } } })],
    [
      'amazonBedrock.cachePoint',
      text({ amazonBedrock: { cachePoint: { type: 'default', ttl: '1h' } } }),
    ],
    [
      "a tool output's own providerOptions",
      toolResult({
        type: 'text',
        value: 'Contents.',
        providerOptions: { anthropic: { cacheControl: hour } },
      }),
    ],
    [
      "a tool output content part's providerOptions",
      toolResult({
        type: 'content',
        value: [
          {
            type: 'text',
            text: 'Contents.',
            providerOptions: { anthropic: { cache_control: hour } },
          },
        ],
      }),
    ],
  ])('uses 1 hour when an earlier message carries a 1-hour %s', (_, marked) => {
    expect(cacheTtl([marked, { role: 'assistant', content: 'Read.' }, ask])).toBe('1h');
  });

  it('uses 5 minutes when no breakpoint uses 1 hour', () => {
    expect(cacheTtl([text({ anthropic: { cache_control: { type: 'ephemeral' } } }), ask])).toBe(
      '5m',
    );
  });
});

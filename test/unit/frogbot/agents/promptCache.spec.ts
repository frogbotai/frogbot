import type { ModelMessage } from 'ai';
import { describe, expect, it } from 'vitest';

import {
  cacheTtl,
  callerBreakpoints,
  coreBreakpoints,
  runCacheTtl,
  systemCacheTtl,
} from '../../../../packages/frogbot/src/agents/promptCache.js';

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

describe('runCacheTtl', () => {
  it.each([
    [undefined, true, '1h'],
    [undefined, false, '5m'],
    ['auto', true, '1h'],
    ['auto', false, '5m'],
    ['5m', true, '5m'],
    ['1h', false, '1h'],
  ] as const)('maps %s with humanPaced %s to %s', (setting, humanPaced, ttl) => {
    expect(runCacheTtl(setting, humanPaced)).toBe(ttl);
  });

  it("lets the run's 1-hour base win over a history with no breakpoint", () => {
    expect(cacheTtl([ask], '1h')).toBe('1h');
  });

  it("keeps a 5-minute base's tail at 5 minutes after the caller's 1-hour, then 5-minute, breakpoints", () => {
    const marked = [
      text({ anthropic: { cacheControl: hour } }),
      { role: 'assistant', content: 'Read.' } as ModelMessage,
      text({ anthropic: { cacheControl: { type: 'ephemeral' } } }),
      ask,
    ];

    expect(cacheTtl(marked, '5m')).toBe('5m');
    expect(systemCacheTtl(marked, '5m')).toBe('1h');
  });

  it("keeps the tail at 5 minutes after the caller's 5-minute breakpoint", () => {
    expect(
      cacheTtl([text({ anthropic: { cacheControl: { type: 'ephemeral' } } }), ask], '1h'),
    ).toBe('5m');
  });
});

describe('callerBreakpoints', () => {
  const ephemeral = { type: 'ephemeral' };

  it("counts provider-key markers on parts, messages and tool outputs, but not core's", () => {
    expect(
      callerBreakpoints([
        text({ anthropic: { cacheControl: ephemeral } }),
        text({ unknown: { cache_control: ephemeral } }),
        { role: 'user', content: 'Doc.', providerOptions: { bedrock: { cachePoint: {} } } },
        toolResult({
          type: 'text',
          value: 'Contents.',
          providerOptions: { amazonBedrock: { cachePoint: {} } },
        }),
        ask,
      ]),
    ).toBe(3);
  });

  it('counts a message marker and a marker on its last part as two, as Bedrock sends both', () => {
    expect(
      callerBreakpoints([
        {
          role: 'user',
          content: [
            { type: 'text', text: 'One.', providerOptions: { bedrock: { cachePoint: {} } } },
          ],
          providerOptions: { bedrock: { cachePoint: {} } },
        },
      ]),
    ).toBe(2);
  });

  it('counts a message marker and a marker on an earlier part as two', () => {
    expect(
      callerBreakpoints([
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'One.',
              providerOptions: { anthropic: { cacheControl: ephemeral } },
            },
            { type: 'text', text: 'Two.' },
          ],
          providerOptions: { anthropic: { cacheControl: ephemeral } },
        },
      ]),
    ).toBe(2);
  });

  it.each([
    [0, { tail: true, system: true }],
    [2, { tail: true, system: true }],
    [3, { tail: true, system: false }],
    [4, { tail: false, system: false }],
  ])('fits core breakpoints beside %i of the caller', (count, fit) => {
    const messages = Array.from({ length: count }, () =>
      text({ anthropic: { cacheControl: ephemeral } }),
    );

    expect(coreBreakpoints([...messages, ask])).toEqual(fit);
  });
});

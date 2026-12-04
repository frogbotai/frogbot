import type { ModelMessage, UIMessage } from 'ai';
import { describe, expect, it } from 'vitest';

import { stepReasoning } from '../../../../packages/frogbot/src/uploads/foreignReasoning.js';
import {
  asked,
  reasoningSent,
  replied,
  said,
  sendTo,
  textSent,
  thought,
} from './reasoningHistory.js';

type Family = { name: string; model: string; sibling: string; namespace: string };

const families: Family[] = [
  {
    name: 'Claude',
    model: 'bedrock/us.anthropic.claude-opus-5-5',
    sibling: 'bedrock/us.anthropic.claude-haiku-5-5',
    namespace: 'bedrock',
  },
  {
    name: 'GPT and gpt-oss',
    model: 'bedrock/us.openai.gpt-6.1-sol',
    sibling: 'bedrock/us.openai.gpt-6-luna',
    namespace: 'bedrock',
  },
  {
    name: 'Grok',
    model: 'bedrock/us.xai.grok-4.7',
    sibling: 'bedrock/us.xai.grok-4.5',
    namespace: 'bedrock',
  },
  {
    name: 'Gemini',
    model: 'google/gemini-3.1-pro-preview',
    sibling: 'google/gemini-3-flash-preview',
    namespace: 'google',
  },
  {
    name: 'open-weight on Bedrock',
    model: 'bedrock/us.moonshotai.kimi-k3',
    sibling: 'bedrock/zai.glm-5',
    namespace: 'bedrock',
  },
  {
    name: 'Nova',
    model: 'bedrock/us.amazon.nova-lite-v1:0',
    sibling: 'bedrock/us.amazon.nova-pro-v1:0',
    namespace: 'bedrock',
  },
];

const pairs = families.flatMap((from) => families.map((to) => ({ from, to })));

function history(from: Family, text?: string): UIMessage[] {
  return [
    asked('Is 391 prime?'),
    replied(from.model, thought({ namespace: from.namespace, text }), said('No, 17 × 23.')),
    asked('Repeat the number only.'),
  ];
}

function target(from: Family, to: Family): string {
  return from === to && from.name === 'Claude' ? from.sibling : to.model;
}

describe.each([
  { kind: 'reasoning with text', text: undefined },
  { kind: 'a signature-only reasoning part', text: '' },
])('switching model families after $kind', ({ text }) => {
  it.each(pairs)('$from.name to $to.name', async ({ from, to }) => {
    const chat = history(from, text);
    const stored = structuredClone(chat);

    const sent = await sendTo(target(from, to), chat);

    expect(reasoningSent(sent)).toHaveLength(from === to ? 1 : 0);
    expect(textSent(sent)).toEqual(['Is 391 prime?', 'No, 17 × 23.', 'Repeat the number only.']);
    expect(chat).toEqual(stored);
    expect(reasoningSent(await sendTo(from.model, chat))).toEqual([
      {
        text: text ?? 'Checking 17 × 23.',
        providerOptions: { [from.namespace]: { signature: 'sig-1' } },
      },
    ]);
  });
});

describe('switching within a family', () => {
  it.each(families.filter(({ name }) => name !== 'Claude'))(
    'leaves out reasoning from another $name model',
    async (family) => {
      expect(reasoningSent(await sendTo(family.sibling, history(family)))).toEqual([]);
    },
  );
});

describe('a multi-step turn on one model', () => {
  it.each(families)('keeps every reasoning part of $name', async (family) => {
    const turn = replied(
      family.model,
      thought({ namespace: family.namespace, text: 'Look it up.' }),
      {
        type: 'dynamic-tool',
        toolName: 'lookup',
        toolCallId: 'call-1',
        state: 'output-available',
        input: {},
        output: '17 × 23',
      },
      thought({ namespace: family.namespace, text: 'It factors.' }),
      said('No, 17 × 23.'),
    );

    const sent = await sendTo(family.model, [asked('Is 391 prime?'), turn, asked('Again')]);

    expect(reasoningSent(sent).map(({ text }) => text)).toEqual(['Look it up.', 'It factors.']);
  });
});

describe('a steer that switches the model mid-turn', () => {
  const step: ModelMessage[] = [
    { role: 'user', content: 'Is 391 prime?' },
    {
      role: 'assistant',
      content: [
        {
          type: 'reasoning',
          text: 'Look it up.',
          providerOptions: { bedrock: { signature: 's' } },
        },
        { type: 'tool-call', toolCallId: 'call-1', toolName: 'lookup', input: {} },
      ],
    },
  ];

  const resolve = (name: string) => name;

  it.each(pairs)('$from.name, then $to.name', ({ from, to }) => {
    const sent = stepReasoning({
      messages: step,
      writers: [from.model],
      model: target(from, to),
      resolve,
    });

    const parts = (sent[1].content as Array<{ type: string }>).map(({ type }) => type);

    expect(parts).toEqual(from === to ? ['reasoning', 'tool-call'] : ['tool-call']);
  });
});

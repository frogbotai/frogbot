import type { ModelMessage, UIMessage } from 'ai';
import { describe, expect, it } from 'vitest';

import {
  dropForeignReasoning,
  reasoningAuthor,
  stepReasoning,
} from '../../../../../packages/frogbot/src/chat/modelInput/foreignReasoning.js';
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
    sibling: 'bedrock/us.zai.glm-5.4',
    namespace: 'bedrock',
  },
  {
    name: 'Nova',
    model: 'bedrock/us.amazon.nova-lite-v1:0',
    sibling: 'bedrock/us.amazon.nova-pro-v1:0',
    namespace: 'bedrock',
  },
];

const pairs = families
  .flatMap((from) => families.map((to) => ({ from, to })))
  .filter(({ from, to }) => from === to || from.name === 'Claude' || to.name === 'Claude');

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
  it.each(families.filter(({ name }) => name === 'Gemini' || name === 'Nova'))(
    'leaves out reasoning from another $name model',
    async (family) => {
      expect(reasoningSent(await sendTo(family.sibling, history(family)))).toEqual([]);
    },
  );
});

describe('a multi-step turn on one model', () => {
  it.each(families.filter(({ name }) => name === 'Claude' || name === 'Gemini'))(
    'keeps every reasoning part of $name',
    async (family) => {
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
    },
  );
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
      promptModel: from.model,
      model: target(from, to),
      resolve,
    });

    const parts = (sent[1].content as Array<{ type: string }>).map(({ type }) => type);

    expect(parts).toEqual(from === to ? ['reasoning', 'tool-call'] : ['tool-call']);
  });
});

describe('a turn that more than one model wrote', () => {
  const opus = families[0].model;
  const gpt = families[1].model;
  const resolve = (name: string) => name;

  function step(author: string, text: string): ModelMessage {
    return {
      role: 'assistant',
      content: [
        {
          type: 'reasoning',
          text,
          providerOptions: { bedrock: { signature: 's' }, frogbot: { model: author } },
        },
        { type: 'tool-call', toolCallId: 'call-1', toolName: 'lookup', input: {} },
      ],
    };
  }

  it('keeps Claude’s own step reasoning after a steer switched the turn from GPT to Claude', () => {
    const sent = stepReasoning({
      messages: [{ role: 'user', content: 'Look up paint.' }, step(opus, 'Claude plans.')],
      promptModel: gpt,
      model: opus,
      resolve,
    });

    expect(sent[1].content).toHaveLength(2);
  });

  it('leaves out the step reasoning GPT wrote before a steer switched the turn to Claude', () => {
    const sent = stepReasoning({
      messages: [{ role: 'user', content: 'Look up paint.' }, step(gpt, 'GPT plans.')],
      promptModel: opus,
      model: opus,
      resolve,
    });

    expect((sent[1].content as Array<{ type: string }>).map(({ type }) => type)).toEqual([
      'tool-call',
    ]);
  });

  it('sends no empty assistant message when a step held only foreign reasoning', () => {
    const sent = stepReasoning({
      messages: [
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: [{ type: 'reasoning', text: 'Thinking.' }] },
        { role: 'user', content: 'Again' },
      ],
      promptModel: opus,
      model: gpt,
      resolve,
    });

    expect(sent.map(({ role }) => role)).toEqual(['user', 'user']);
  });

  it('judges each stored reasoning part by the model that wrote it', async () => {
    const chat = [
      asked('Read my todos.'),
      replied(gpt, thought({ author: opus, text: 'Claude thinks.' }), said('Done.')),
      asked('Go on.'),
    ];

    expect(reasoningSent(await sendTo(gpt, chat))).toEqual([]);
    expect(reasoningSent(await sendTo(opus, chat)).map(({ text }) => text)).toEqual([
      'Claude thinks.',
    ]);
  });
});

describe('a Gemini reasoning file', () => {
  const pro = 'google/gemini-3.1-pro-preview';
  const flash = 'google/gemini-3-flash-preview';
  const resolve = (name: string) => name;

  it('is left out when the chat switches to another Gemini id', () => {
    const chat = [
      asked('Draw a frog.'),
      replied(
        pro,
        {
          type: 'reasoning-file',
          mediaType: 'image/png',
          url: 'data:image/png;base64,AAAA',
          providerMetadata: { google: { thoughtSignature: 'sig-1' } },
        },
        said('Here it is.'),
      ),
      asked('Again.'),
    ];

    const types = (model: string) =>
      dropForeignReasoning({ messages: chat, model })[1].parts.map(({ type }) => type);

    expect(types(flash)).toEqual(['text']);
    expect(types(pro)).toEqual(['reasoning-file', 'text']);
  });

  it('is left out of a step a steer switched to another Gemini id', () => {
    const sent = stepReasoning({
      messages: [
        { role: 'user', content: 'Draw a frog.' },
        {
          role: 'assistant',
          content: [
            {
              type: 'reasoning-file',
              data: 'AAAA',
              mediaType: 'image/png',
              providerOptions: { google: { thoughtSignature: 'sig-1' } },
            },
            { type: 'tool-call', toolCallId: 'call-1', toolName: 'lookup', input: {} },
          ],
        },
      ],
      promptModel: pro,
      model: flash,
      resolve,
    });

    expect((sent[1].content as Array<{ type: string }>).map(({ type }) => type)).toEqual([
      'tool-call',
    ]);
  });
});

describe('reasoningAuthor', () => {
  const opus = 'bedrock/us.anthropic.claude-opus-5-5';
  const middleware = reasoningAuthor(opus);
  const params = {} as Parameters<NonNullable<typeof middleware.wrapGenerate>>[0]['params'];
  const model = {} as Parameters<NonNullable<typeof middleware.wrapGenerate>>[0]['model'];

  it('tags the reasoning a generate call returns', async () => {
    const result = await middleware.wrapGenerate!({
      doGenerate: () =>
        Promise.resolve({
          content: [
            { type: 'reasoning', text: 'Plan.', providerMetadata: { bedrock: { signature: 's' } } },
            { type: 'text', text: 'Done.' },
          ],
        } as never),
      doStream: () => Promise.resolve({} as never),
      params,
      model,
    });

    expect(result.content).toEqual([
      {
        type: 'reasoning',
        text: 'Plan.',
        providerMetadata: { bedrock: { signature: 's' }, frogbot: { model: opus } },
      },
      { type: 'text', text: 'Done.' },
    ]);
  });

  it('tags a streamed reasoning start and the signed end, and nothing else', async () => {
    const parts = [
      { type: 'reasoning-start', id: 'r' },
      { type: 'reasoning-delta', id: 'r', delta: 'Plan.' },
      { type: 'reasoning-end', id: 'r', providerMetadata: { bedrock: { signature: 's' } } },
      { type: 'text-delta', id: 't', delta: 'Done.' },
    ];

    const { stream } = await middleware.wrapStream!({
      doGenerate: () => Promise.resolve({} as never),
      doStream: () =>
        Promise.resolve({
          stream: new ReadableStream({
            start(controller) {
              for (const part of parts) controller.enqueue(part);

              controller.close();
            },
          }),
        } as never),
      params,
      model,
    });

    const seen: unknown[] = [];

    for await (const part of stream as unknown as AsyncIterable<unknown>) seen.push(part);

    expect(seen).toEqual([
      { type: 'reasoning-start', id: 'r', providerMetadata: { frogbot: { model: opus } } },
      { type: 'reasoning-delta', id: 'r', delta: 'Plan.' },
      {
        type: 'reasoning-end',
        id: 'r',
        providerMetadata: { bedrock: { signature: 's' }, frogbot: { model: opus } },
      },
      { type: 'text-delta', id: 't', delta: 'Done.' },
    ]);
  });
});

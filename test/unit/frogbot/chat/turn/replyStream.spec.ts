import type { UIMessage, UIMessageChunk } from 'ai';
import { createUIMessageStream, readUIMessageStream } from 'ai';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createReplyStream } from '../../../../../packages/frogbot/src/chat/turn/replyStream.js';

type Script = {
  chunks: UIMessageChunk[];
  error?: Error;
  written?: UIMessageChunk[];
  original?: UIMessage[];
};

type CreateStream = (
  options: Parameters<typeof createReplyStream>[0],
) => ReadableStream<UIMessageChunk>;

const originalMessages: UIMessage[] = [
  { id: 'user-1', role: 'user', parts: [{ type: 'text', text: 'Write the page.' }] },
];

const pieces = (text: string) => text.match(/[\s\S]{1,4}/g) ?? [];
const page = JSON.stringify({ title: 'Plan', content: '<p class="row">Launch</p>\n'.repeat(80) });

const begin: UIMessageChunk[] = [{ type: 'start' }, { type: 'start-step' }];
const end: UIMessageChunk[] = [{ type: 'finish-step' }, { type: 'finish', finishReason: 'stop' }];

function started(toolCallId: string, extra: Partial<UIMessageChunk> = {}): UIMessageChunk {
  return {
    type: 'tool-input-start',
    toolCallId,
    toolName: 'write_page',
    ...extra,
  } as UIMessageChunk;
}

function deltas(toolCallId: string, text: string): UIMessageChunk[] {
  return pieces(text).map((inputTextDelta) => ({
    type: 'tool-input-delta',
    toolCallId,
    inputTextDelta,
  }));
}

function available(toolCallId: string, input: unknown): UIMessageChunk {
  return { type: 'tool-input-available', toolCallId, toolName: 'write_page', input };
}

function output(toolCallId: string): UIMessageChunk {
  return { type: 'tool-output-available', toolCallId, output: { saved: true } };
}

const half = page.slice(0, page.length / 2);

const scripts: Record<string, Script> = {
  'a finished call': {
    chunks: [
      ...begin,
      started('a'),
      ...deltas('a', page),
      available('a', JSON.parse(page)),
      output('a'),
      ...end,
    ],
  },
  'a turn stopped mid-input': {
    chunks: [...begin, started('a'), ...deltas('a', half), { type: 'abort' }],
  },
  'a provider error mid-input': {
    chunks: [...begin, started('a'), ...deltas('a', half)],
    error: new Error('The model is overloaded.'),
  },
  'a stop before the first delta': {
    chunks: [...begin, started('a'), { type: 'abort' }],
  },
  'a step that ends mid-input': {
    chunks: [...begin, started('a'), ...deltas('a', half), ...end],
  },
  'an input that is not JSON': {
    chunks: [...begin, started('a'), ...deltas('a', 'not json'), { type: 'abort' }],
  },
  'a plain-text input': {
    chunks: [
      ...begin,
      started('a', { inputEncoding: 'text' }),
      ...deltas('a', '{"looks": "like JSON'),
      { type: 'abort' },
    ],
  },
  'a dynamic tool': {
    chunks: [
      ...begin,
      started('a', { dynamic: true, title: 'Write page' }),
      ...deltas('a', half),
      { type: 'abort' },
    ],
  },
  'a rejected input': {
    chunks: [
      ...begin,
      started('a'),
      ...deltas('a', half),
      {
        type: 'tool-input-error',
        toolCallId: 'a',
        toolName: 'write_page',
        input: half,
        errorText: 'Invalid input.',
      },
      ...end,
    ],
  },
  'a stop while another call waits for approval': {
    chunks: [
      ...begin,
      started('a'),
      started('b'),
      ...pieces(half).flatMap((text) => [...deltas('a', text), ...deltas('b', text)]),
      ...deltas('a', page.slice(half.length)),
      available('a', JSON.parse(page)),
      { type: 'tool-approval-request', toolCallId: 'a', approvalId: 'approval-1' },
      { type: 'abort' },
    ],
  },
  'a call id used again in the next step': {
    chunks: [
      ...begin,
      started('a'),
      ...deltas('a', '{"title":"One"}'),
      available('a', { title: 'One' }),
      output('a'),
      { type: 'finish-step' },
      { type: 'start-step' },
      started('a'),
      ...deltas('a', '{"title":"Tw'),
      { type: 'abort' },
    ],
  },
  'a call id cut off in one step and again in the next': {
    chunks: [
      ...begin,
      started('a'),
      ...deltas('a', '{"title":"One'),
      { type: 'finish-step' },
      { type: 'start-step' },
      started('a'),
      ...deltas('a', '{"title":"Two'),
      { type: 'abort' },
    ],
  },
  'a resumed reply that holds an unfinished call with the same id': {
    original: [
      ...originalMessages,
      {
        id: 'reply-0',
        role: 'assistant',
        parts: [
          { type: 'step-start' },
          {
            type: 'tool-write_page',
            toolCallId: 'a',
            state: 'input-streaming',
            input: { title: 'Old' },
            rawInput: '{"title":"Old',
          },
        ],
      },
    ],
    chunks: [...begin, started('a'), ...deltas('a', '{"title":"New'), { type: 'abort' }],
  },
  'a delta for a call that never started': {
    chunks: [...begin, ...deltas('a', '{"x'), { type: 'abort' }],
  },
  'a delta after its step was reset': {
    chunks: [
      ...begin,
      started('a'),
      ...deltas('a', '{"title":"On'),
      { type: 'reset-step' },
      ...deltas('a', 'e"}'),
      { type: 'abort' },
    ],
  },
  'a call cut off in one step before the next step is reset': {
    chunks: [
      ...begin,
      started('a'),
      ...deltas('a', '{"title":"One'),
      { type: 'finish-step' },
      { type: 'start-step' },
      started('b'),
      ...deltas('b', '{"title":"Tw'),
      { type: 'reset-step' },
      started('b'),
      ...deltas('b', '{"title":"Three'),
      { type: 'abort' },
    ],
  },
  'deltas written after merged ones': {
    chunks: [...begin, started('a'), ...deltas('a', '{"title":"Pl')],
    written: [...deltas('a', 'an","x":1'), { type: 'abort' }],
  },
  "a plugin's own data part": {
    chunks: [...begin, { type: 'data-held-input', data: { note: 'mine' } }, ...end],
  },
};

async function run(
  create: CreateStream,
  { chunks, error, written = [], original = originalMessages }: Script,
) {
  const saved: Array<{ on: string; message: UIMessage }> = [];

  const merged = Promise.withResolvers<void>();

  const reply = create({
    originalMessages: structuredClone(original),
    generateId: () => 'reply-1',
    onError: () => 'Something went wrong.',
    execute: async ({ writer }) => {
      const pending = [...chunks];

      writer.merge(
        new ReadableStream<UIMessageChunk>({
          pull(controller) {
            const chunk = pending.shift();

            if (chunk) controller.enqueue(chunk);
            else if (error) controller.error(error);
            else controller.close();
          },
        }),
      );

      if (written.length === 0) return;

      await merged.promise;
      written.forEach((chunk) => writer.write(chunk));
    },
    onStepEnd: ({ responseMessage }) => {
      saved.push({ on: 'step', message: structuredClone(responseMessage) });

      return Promise.resolve();
    },
    onEnd: ({ responseMessage }) => {
      saved.push({ on: 'end', message: structuredClone(responseMessage) });

      return Promise.resolve();
    },
  });

  const sent: UIMessageChunk[] = [];
  let failure: string | undefined;

  try {
    for await (const chunk of reply) {
      sent.push(chunk);
      if (sent.length === chunks.length) merged.resolve();
    }
  } catch (thrown) {
    failure = String(thrown);
  }

  return { failure, saved, sent };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createReplyStream', () => {
  it.each(Object.entries(scripts))(
    'saves the message and sends the chunks the AI SDK would for %s',
    async (_name, script) => {
      const expected = await run(createUIMessageStream, script);
      const actual = await run(createReplyStream, script);

      expect(actual).toStrictEqual(expected);
      expect(JSON.stringify(actual.saved)).toBe(JSON.stringify(expected.saved));
    },
  );

  it('saves and sends what the AI SDK would for random replies', async () => {
    let state = 7;
    let cutOff = 0;

    const int = (max: number) => {
      state = (state * 1664525 + 1013904223) % 4294967296;

      return Math.floor((state / 4294967296) * max);
    };

    const pick = <T>(items: readonly T[]): T => items[int(items.length)];
    const texts = ['{"a":1}', '{"t":"x\\', 'plain', '[1,', '', '"\u00e9', '{', '}'];
    const kinds = [{}, { dynamic: true }, { inputEncoding: 'text' }, { providerExecuted: true }];

    const step = (): UIMessageChunk[] => {
      const chunks: UIMessageChunk[] = [{ type: 'start-step' }];
      const calls = new Map<string, object | null>();

      for (let left = int(14); left > 0; left--) {
        const id = pick(['a', 'b', 'c']);
        const action = int(24);
        const kind = calls.get(id);

        if (action === 0) {
          chunks.push({ type: 'reset-step' });
          calls.clear();
        } else if (kind === undefined) {
          calls.set(id, pick(kinds));
          chunks.push(started(id, calls.get(id)!));
        } else if (kind === null) {
          continue;
        } else if (action < 18) {
          chunks.push({ type: 'tool-input-delta', toolCallId: id, inputTextDelta: pick(texts) });
        } else {
          chunks.push({ ...available(id, { left }), ...kind });
          if (int(2)) chunks.push({ ...output(id), ...kind });
          calls.set(id, null);
        }
      }

      return int(5) ? [...chunks, { type: 'finish-step' }] : chunks;
    };

    for (let index = 0; index < 500; index++) {
      const script: Script = {
        chunks: [
          { type: 'start' },
          ...Array.from({ length: 1 + int(3) }, step).flat(),
          ...pick<UIMessageChunk[]>([[], [{ type: 'abort' }], [{ type: 'finish' }]]),
        ],
        ...(int(4) === 0 ? { error: new Error('The model is overloaded.') } : {}),
      };

      const expected = await run(createUIMessageStream, script);
      const actual = await run(createReplyStream, script);

      expect(actual, JSON.stringify(script)).toStrictEqual(expected);

      if (JSON.stringify(expected.saved).includes('input-streaming')) cutOff++;
    }

    expect(cutOff).toBeGreaterThan(100);
  }, 60_000);

  it('keeps the partial input of a stopped call', async () => {
    const { saved, sent } = await run(createReplyStream, scripts['a turn stopped mid-input']);
    let shown: UIMessage | undefined;

    for await (const message of readUIMessageStream({
      stream: new ReadableStream({
        start(controller) {
          for (const chunk of sent) controller.enqueue(chunk);

          controller.close();
        },
      }),
    })) {
      shown = message;
    }

    expect(saved.at(-1)?.message.parts.at(-1)).toMatchObject({
      state: 'input-streaming',
      input: { title: 'Plan', content: expect.stringMatching(/^<p class="row">Launch/) },
      rawInput: half,
    });
    expect(shown?.parts).toEqual(saved.at(-1)?.message.parts);
  });

  it.each(['a finished call', 'a turn stopped mid-input'])(
    'does not parse the input again on every delta for %s',
    async (name) => {
      const parse = vi.spyOn(JSON, 'parse');

      await run(createReplyStream, scripts[name]);

      const parsedCharacters = parse.mock.calls.reduce((total, [text]) => total + text.length, 0);

      expect(parsedCharacters).toBeLessThanOrEqual(page.length * 2);
    },
  );
});

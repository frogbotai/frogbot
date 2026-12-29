import type { UIMessage } from 'ai';
import { convertArrayToReadableStream } from 'ai/test';
import { beforeEach, expect, it, vi } from 'vitest';

import type { StreamTurnProps } from '../../../../../packages/frogbot/src/chat/turn/streamTurn.js';

const saved = vi.hoisted(() => vi.fn());

vi.mock('../../../../../packages/frogbot/src/chat/turn/state.js', () => ({
  holdTurn: () => ({ signal: new AbortController().signal, stop: () => {}, stopped: () => false }),
  findStopRequestedAt: () => Promise.resolve(null),
  releaseTurn: () => Promise.resolve(false),
  holdsClaim: () => Promise.resolve(true),
}));

vi.mock('../../../../../packages/frogbot/src/chat/turn/events.js', () => ({
  openTurnEventLog: () =>
    Promise.resolve({ tap: () => new TransformStream(), drain: () => Promise.resolve() }),
}));

vi.mock('../../../../../packages/frogbot/src/chat/turn/selection.js', () => ({
  assertStoredSelection: () => Promise.resolve({ model: 'test/writer' }),
}));

vi.mock('../../../../../packages/frogbot/src/chat/compaction/history.js', async (original) => ({
  ...(await original<object>()),
  toCompactedModelMessages: () => Promise.resolve([]),
}));

vi.mock('../../../../../packages/frogbot/src/chat/turn/messages.js', async (original) => ({
  ...(await original<object>()),
  persistTurnMessage: () => Promise.resolve(),
}));

vi.mock('../../../../../packages/frogbot/src/chat/messagePersistence.js', async (original) => ({
  ...(await original<object>()),
  persistAssistantMessage: saved,
}));

const { streamTurn } = await import('../../../../../packages/frogbot/src/chat/turn/streamTurn.js');

const page = JSON.stringify({ title: 'Plan', content: '<p class="row">Launch</p>\n'.repeat(80) });
const half = page.slice(0, page.length / 2);

async function write(text: string, ending: object[]) {
  const deltas = (text.match(/[\s\S]{1,4}/g) ?? []).map((delta) => ({
    type: 'tool-input-delta',
    id: 'call-1',
    delta,
  }));

  const parts = [
    { type: 'start' },
    { type: 'start-step', request: {}, warnings: [] },
    { type: 'tool-input-start', id: 'call-1', toolName: 'write_page' },
    ...deltas,
    ...ending,
  ];

  const req = { context: {}, frogbot: { config: { ai: {} }, createRequest: () => req } };
  const message: UIMessage = { id: 'user-1', role: 'user', parts: [{ type: 'text', text: 'Go' }] };

  const { persistence, uiMessageStream } = await streamTurn({
    req,
    agent: {
      slug: 'writer',
      config: { tools: [] },
      aiAgent: {
        tools: {},
        stream: () => Promise.resolve({ stream: convertArrayToReadableStream(parts) }),
      },
    },
    claim: { chatId: 'chat-1', attempt: 'attempt-1' },
    selection: {},
    uiMessages: [message],
  } as unknown as StreamTurnProps);

  const sent: string[] = [];

  for await (const chunk of uiMessageStream) {
    if (chunk.type === 'tool-input-delta') sent.push(chunk.inputTextDelta);
  }

  await persistence;

  return sent.join('');
}

beforeEach(() => {
  vi.restoreAllMocks();
  saved.mockReset();
});

it.each([
  [
    'finished',
    page,
    [
      {
        type: 'tool-call',
        toolCallId: 'call-1',
        toolName: 'write_page',
        input: JSON.parse(page) as object,
      },
    ],
  ],
  ['stopped', half, [{ type: 'abort' }]],
])(
  'sends and saves a %s page without parsing it again on every token',
  async (_name, text, ending) => {
    const parse = vi.spyOn(JSON, 'parse');

    expect(await write(text, ending)).toBe(text);

    const parsedCharacters = parse.mock.calls.reduce((total, [json]) => total + json.length, 0);

    expect(parsedCharacters).toBeLessThanOrEqual(page.length * 2);
    expect(saved).toHaveBeenCalledOnce();
    expect(saved.mock.calls[0][0]).toMatchObject({
      message: {
        parts: [
          { type: 'step-start' },
          {
            type: 'tool-write_page',
            input: { title: 'Plan', content: expect.stringMatching(/^<p class="row">Launch/) },
          },
        ],
      },
    });
  },
);

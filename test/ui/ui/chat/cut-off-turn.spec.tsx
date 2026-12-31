import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { UIMessage, UIMessageChunk } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChatPlatformAdapter } from '../../../../packages/ui/src/chat/adapter';
import { Chat } from '../../../../packages/ui/src/chat/chat';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';
import { type } from './composerEditor';

const CUT_OFF = 'The reply was interrupted before it finished.';

const agent = {
  slug: 'local',
  label: 'Local',
  source: 'config' as const,
  defaultModel: 'openai/gpt-4o',
  models: ['openai/gpt-4o'],
};

const call: UIMessageChunk[] = [
  { type: 'start', messageId: 'reply-1' },
  { type: 'start-step' },
  {
    type: 'tool-input-available',
    toolCallId: 'call-1',
    toolName: 'generate_image',
    input: { prompt: 'a frog' },
    dynamic: true,
  },
];

const finished: UIMessageChunk[] = [
  { type: 'finish-step' },
  { type: 'finish', finishReason: 'tool-calls' },
];

type Ending = 'close' | Error;

function stream(chunks: UIMessageChunk[], ending: Ending) {
  const queue = [...chunks];

  return new ReadableStream<UIMessageChunk>({
    pull: (controller) => {
      const chunk = queue.shift();

      if (chunk) controller.enqueue(chunk);
      else if (ending === 'close') controller.close();
      else controller.error(ending);
    },
  });
}

function chatAdapter(chunks: UIMessageChunk[], ending: Ending): ChatPlatformAdapter {
  return {
    loadManifest: () =>
      Promise.resolve({ defaultAgent: 'local', agents: [agent], transcribe: false }),
    createTransport: () => ({
      sendMessages: () => Promise.resolve(stream(chunks, ending)),
      reconnectToStream: () => Promise.resolve(null),
    }),
    listChats: ({ page }) =>
      Promise.resolve({
        docs: [],
        page,
        totalDocs: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPrevPage: false,
      }),
    getChat: (chatId) =>
      Promise.resolve({ id: chatId, agent: 'local', title: String(chatId), lastMessageAt: '' }),
    loadMessages: () => Promise.resolve({ messages: [], queued: [] }),
  };
}

async function send(chunks: UIMessageChunk[], ending: Ending) {
  const user = userEvent.setup();

  render(
    <ChatProvider adapter={chatAdapter(chunks, ending)}>
      <Chat agent="local" detail="verbose" />
    </ChatProvider>,
  );

  type('Make a frog', await screen.findByRole('textbox', { name: 'Message' }));
  await user.click(await screen.findByRole('button', { name: 'Send' }));
  await screen.findByRole('button', { name: 'Send' });
  await act(() => Promise.resolve());
}

const card = () => document.querySelector<HTMLElement>('[data-part="tool"][data-status]');

describe('a turn cut off mid-call', { timeout: 20_000 }, () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({
      addEventListener: vi.fn(),
      matches: false,
      removeEventListener: vi.fn(),
    }));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('stops the card and says so when the stream closes without a finish', async () => {
    await send(call, 'close');

    await waitFor(() => expect(card()?.dataset.status).toBe('stopped'));

    expect(screen.getByText(CUT_OFF)).toBeTruthy();
  });

  it('stops the card when the connection drops', async () => {
    await send(call, new TypeError('network error'));

    await waitFor(() => expect(card()?.dataset.status).toBe('stopped'));

    expect(screen.getByText('network error')).toBeTruthy();
    expect(screen.queryByText(CUT_OFF)).toBeNull();
  });

  it('stops the card when the stream ends with an error', async () => {
    await send([...call, { type: 'error', errorText: 'The database went away.' }], 'close');

    await waitFor(() => expect(card()?.dataset.status).toBe('stopped'));

    expect(screen.getByText('The database went away.')).toBeTruthy();
  });

  it('stops the card when the turn is aborted elsewhere', async () => {
    await send([...call, { type: 'abort' }], 'close');

    await waitFor(() => expect(card()?.dataset.status).toBe('stopped'));

    expect(screen.queryByText(CUT_OFF)).toBeNull();
  });

  it('leaves a call waiting on a person alone after a normal finish', async () => {
    await send([...call, ...finished], 'close');

    expect(card()?.dataset.status).toBe('running');
    expect(screen.queryByText(CUT_OFF)).toBeNull();
  });
});

type State = 'running' | 'awaiting' | 'idle';

type Recovery = {
  ending?: Ending;
  states: (State | Error)[];
  replays?: [UIMessageChunk[], Ending][];
  saved?: UIMessage[];
};

const question: UIMessage = {
  id: 'user-1',
  role: 'user',
  parts: [{ type: 'text', text: 'Make a frog' }],
};

const answered: UIMessageChunk[] = [
  ...call,
  { type: 'tool-output-available', toolCallId: 'call-1', output: 'frog.png', dynamic: true },
  { type: 'finish-step' },
  { type: 'start-step' },
  { type: 'text-start', id: 'text-1' },
  { type: 'text-delta', id: 'text-1', delta: 'Here is your frog.' },
  { type: 'text-end', id: 'text-1' },
  { type: 'finish-step' },
  { type: 'finish', finishReason: 'stop' },
];

async function sendAndLose({ ending = 'close', states, replays = [], saved = [] }: Recovery) {
  const user = userEvent.setup();
  const left = [...states];
  const streams = [...replays];
  const loadTurnState = vi.fn(() => {
    const next = left.length > 1 ? left.shift() : left[0];

    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next as State);
  });

  const stopTurn = vi.fn(() => Promise.resolve());
  const onError = vi.fn();
  let sent = false;

  const adapter: ChatPlatformAdapter = {
    ...chatAdapter(call, ending),
    createTransport: ({ onTurnId }) => ({
      resumeStreamIsReplay: true,
      sendMessages: () => {
        sent = true;
        onTurnId?.('turn-1');

        return Promise.resolve(stream(call, ending));
      },
      reconnectToStream: () => {
        const next = sent ? streams.shift() : undefined;

        return Promise.resolve(next ? stream(...next) : null);
      },
    }),
    loadMessages: () => Promise.resolve({ messages: sent ? saved : [], queued: [] }),
    loadTurnState,
    stopTurn,
  };

  render(
    <ChatProvider adapter={adapter}>
      <Chat agent="local" chatId="chat-1" detail="verbose" onError={onError} />
    </ChatProvider>,
  );

  type('Make a frog', await screen.findByRole('textbox', { name: 'Message' }));
  await user.click(await screen.findByRole('button', { name: 'Send' }));
  await waitFor(() => expect(card()).toBeTruthy());

  return { loadTurnState, onError, stopTurn, user };
}

describe('a reply whose server went away', { timeout: 20_000 }, () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({
      addEventListener: vi.fn(),
      matches: false,
      removeEventListener: vi.fn(),
    }));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it.each([
    ['closes', 'close' as const],
    ['drops', new TypeError('network error')],
  ])('keeps the call running and follows the turn when the stream %s', async (_, ending) => {
    const { loadTurnState, onError } = await sendAndLose({
      ending,
      states: [new TypeError('Failed to fetch'), 'running'],
      replays: [
        [call, 'close'],
        [answered, 'close'],
      ],
    });

    await waitFor(() => expect(loadTurnState).toHaveBeenCalled(), { timeout: 5_000 });

    expect(card()?.dataset.status).toBe('running');
    expect(screen.queryByText(CUT_OFF)).toBeNull();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy();

    await screen.findByText('Here is your frog.', undefined, { timeout: 8_000 });
    await screen.findByRole('button', { name: 'Send' });

    expect(card()?.dataset.status).toBe('done');
    expect(screen.queryByText(CUT_OFF)).toBeNull();
    expect(screen.queryByText('network error')).toBeNull();
    expect(onError).not.toHaveBeenCalled();
  });

  it('shows the saved reply when the turn ended while the chat was away', async () => {
    await sendAndLose({
      states: ['idle'],
      saved: [
        question,
        { id: 'reply-1', role: 'assistant', parts: [{ type: 'text', text: 'Saved frog.' }] },
      ],
    });

    await screen.findByText('Saved frog.', undefined, { timeout: 5_000 });

    expect(screen.queryByText(CUT_OFF)).toBeNull();
  });

  it('says the reply was interrupted when nothing runs it any more', async () => {
    await sendAndLose({ states: ['running', 'idle'], saved: [question] });

    await screen.findByText(CUT_OFF, undefined, { timeout: 5_000 });

    expect(screen.getByRole('button', { name: 'Send' })).toBeTruthy();
  });

  it('gives up at once when the chat can no longer be read', async () => {
    await sendAndLose({
      states: [Object.assign(new Error('Forbidden'), { status: 403 }), 'running'],
    });

    await screen.findByText(CUT_OFF, undefined, { timeout: 5_000 });

    expect(card()?.dataset.status).toBe('stopped');
  });

  it('stops the turn on the server while the chat is reconnecting', async () => {
    const { loadTurnState, stopTurn, user } = await sendAndLose({
      states: [new TypeError('Failed to fetch')],
    });

    await waitFor(() => expect(loadTurnState).toHaveBeenCalled(), { timeout: 5_000 });
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(card()?.dataset.status).toBe('stopped'));

    expect(stopTurn).toHaveBeenCalledWith('local', 'chat-1', 'turn-1');
    expect(screen.queryByText(CUT_OFF)).toBeNull();
  });
});

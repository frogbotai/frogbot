import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { UIMessageChunk } from 'ai';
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

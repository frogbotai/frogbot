import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ChatInit, UIMessage } from 'ai';
import { APICallError } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  status: 'ready',
  error: undefined as Error | undefined,
  messages: [] as UIMessage[],
  sendMessage: vi.fn(),
  stop: vi.fn(),
  setMessages: vi.fn(),
  addToolOutput: vi.fn(),
  addToolApprovalResponse: vi.fn(),
  clearError: vi.fn(),
  options: undefined as ChatInit<UIMessage> | undefined,
  refresh: vi.fn(),
  fetch: vi.fn(),
  buildMetadata: vi.fn(() => ({ source: 'ui' })),
  executeClientTool: vi.fn(),
  adapter: undefined as unknown as ChatPlatformAdapter,
  agents: [] as ChatManifest['agents'],
  toolRenderers: [] as ToolRenderer[],
  commands: [] as ComposerCommand[],
  dataRenderers: [] as DataRenderer[],
  history: {
    messages: [] as UIMessage[],
    queued: [] as UIMessage[],
    loadedChatId: undefined as string | undefined,
    loading: false,
  },
}));

vi.mock('@ai-sdk/react', () => ({
  useChat: (options: ChatInit<UIMessage>) => {
    state.options = options;

    return state;
  },
}));

vi.mock('../../../../packages/ui/src/chat/provider', () => ({
  useChatProvider: () => ({
    adapter: state.adapter,
    loading: false,
    manifest: { defaultAgent: 'support', agents: state.agents, transcribe: false },
    toolRenderers: state.toolRenderers,
    dataRenderers: state.dataRenderers,
    commands: state.commands,
  }),
}));

vi.mock('../../../../packages/ui/src/chat/use-chat-messages', () => ({
  useChatMessages: () => state.history,
}));

vi.mock('../../../../packages/ui/src/chat/use-chats', () => ({
  emitChatMutation: vi.fn(),
  useChatDocument: () => ({ refresh: vi.fn() }),
  useChats: () => ({
    docs: [
      { id: 'one', agent: 'support', title: 'One' },
      { id: 'two', agent: 'support', title: null },
    ],
    loading: false,
    refresh: state.refresh,
  }),
}));

import type { ChatManifest } from '@frogbotai/protocol';

import type { ChatPlatformAdapter } from '../../../../packages/ui/src/chat/adapter';
import { Chat, type ChatSidebarContext } from '../../../../packages/ui/src/chat/chat';
import { ChatDock } from '../../../../packages/ui/src/chat/chat-dock';
import { ChatHistory } from '../../../../packages/ui/src/chat/chat-history';
import type { ComposerCommand } from '../../../../packages/ui/src/chat/composer/context';
import { ComposerMenuItem } from '../../../../packages/ui/src/chat/composer/controls';
import type { DataRenderer } from '../../../../packages/ui/src/chat/data-part';
import { createRestChatAdapter } from '../../../../packages/ui/src/chat/rest/adapter';
import { SteeredPart } from '../../../../packages/ui/src/chat/steered-part';
import type {
  ToolRenderer,
  ToolRendererProps,
} from '../../../../packages/ui/src/chat/tool-registry';
import { emitChatMutation } from '../../../../packages/ui/src/chat/use-chats';
import { composerInput, composerText, insertMention, paste, press, type } from './composerEditor';

const supportAgent: ChatManifest['agents'][number] = {
  slug: 'support',
  label: 'Support',
  source: 'config',
  defaultModel: 'openai/gpt-4o',
  models: ['openai/gpt-4o'],
};

function setAdapter(assetsSlug?: string, omit: string[] = assetsSlug ? [] : ['uploadAttachment']) {
  const adapter: ChatPlatformAdapter = {
    ...createRestChatAdapter({
      fetch: state.fetch,
      chatsSlug: 'chats',
      messagesSlug: 'messages',
      assetsSlug,
    }),
    buildMetadata: state.buildMetadata,
    executeClientTool: state.executeClientTool,
  };

  state.adapter = Object.fromEntries(
    Object.entries(adapter).filter(([key]) => !omit.includes(key)),
  ) as ChatPlatformAdapter;
}

const renderSidebar = (context: ChatSidebarContext) => (
  <ChatHistory
    chats={context.chats}
    activeChatId={context.activeChatId}
    fallbackTitle="Untitled"
    onChatChange={context.selectChat}
  />
);

const props = {
  agent: 'support',
  fallbackTitle: 'Untitled',
  emptyContent: 'Empty',
  errorContent: (error: Error) => error.message,
  abortedContent: 'Aborted',
  renderSidebar,
};

const message: UIMessage = {
  id: 'user-1',
  role: 'user',
  parts: [{ type: 'text', text: 'Hello' }],
};

async function sendTransportMessage() {
  state.fetch.mockResolvedValue(
    new Response(new ReadableStream({ start: (controller) => controller.close() })),
  );

  const transport = (state.options as ChatInit<UIMessage>).transport;

  await transport?.sendMessages({
    trigger: 'submit-message',
    chatId: 'chat',
    messageId: message.id,
    messages: [message],
    abortSignal: undefined,
  });

  return JSON.parse(state.fetch.mock.calls[0][1].body as string);
}

describe('Chat', () => {
  afterEach(() => vi.useRealTimers());

  beforeEach(() => {
    state.status = 'ready';
    state.error = undefined;
    state.messages = [];
    state.sendMessage.mockReset();
    state.stop.mockReset();
    state.setMessages.mockReset();
    state.addToolOutput.mockReset();
    state.clearError.mockReset();
    state.refresh.mockReset();
    state.executeClientTool.mockReset();
    state.fetch.mockReset();
    state.history = { messages: [], queued: [], loadedChatId: undefined, loading: false };
    state.agents = [];
    state.toolRenderers = [];
    vi.mocked(emitChatMutation).mockClear();
    setAdapter();
  });

  it('seeds AI SDK chat state with prefetched messages', () => {
    render(<Chat {...props} chatId="chat-1" initialMessages={[message]} />);

    expect(state.options).toMatchObject({ id: 'chat-1', messages: [message] });
  });

  it("reconnects to the open chat's reply in progress", async () => {
    render(<Chat {...props} chatId="chat-1" />);

    state.fetch.mockResolvedValue(new Response(null, { status: 204 }));

    expect(state.options).toMatchObject({ resume: true });
    expect(
      await state.options?.transport?.reconnectToStream({ chatId: 'chat-1', metadata: undefined }),
    ).toBeNull();
    expect(String(state.fetch.mock.calls[0][0])).toContain('/agents/support/chats/chat-1/stream');
  });

  it('leaves messages that are still loading alone when no reply is in progress', async () => {
    state.history = { ...state.history, loading: true };
    render(<Chat {...props} chatId="chat-1" />);

    state.fetch.mockResolvedValue(new Response(null, { status: 204 }));

    await state.options?.transport?.reconnectToStream({ chatId: 'chat-1', metadata: undefined });

    expect(state.fetch).toHaveBeenCalledOnce();
    expect(state.setMessages).not.toHaveBeenCalled();
  });

  it.each(['ready', 'error'])(
    'reloads the messages of a %s chat whose reply already ended',
    async (status) => {
      state.status = status;
      render(<Chat {...props} chatId="chat-1" />);

      state.fetch.mockImplementation((input: RequestInfo | URL) =>
        Promise.resolve(
          String(input).includes('/stream')
            ? new Response(null, { status: 204 })
            : Response.json({ docs: [{ ...message, chat: 'chat-1', status: 'active' }] }),
        ),
      );

      await state.options?.transport?.reconnectToStream({ chatId: 'chat-1', metadata: undefined });

      await waitFor(() =>
        expect(state.setMessages).toHaveBeenCalledWith([expect.objectContaining({ id: 'user-1' })]),
      );

      expect(state.clearError).toHaveBeenCalledTimes(status === 'error' ? 1 : 0);
    },
  );

  it('renders no sidebar by default', () => {
    const { container } = render(<Chat agent="support" />);

    expect(container.querySelector('.fb-chat-shell__sidebar')).toBeNull();
  });

  it('passes its placeholder to the composer', () => {
    render(<Chat agent="support" placeholder="Ask about this page" />);

    expect(screen.getByText('Ask about this page')).toBeTruthy();
  });

  it('renders a caller-provided sidebar with history context', () => {
    const { container } = render(<Chat {...props} defaultChatId="one" />);

    expect(container.querySelector('.fb-chat-shell__sidebar')).toBeTruthy();
    expect(screen.getByText('One').getAttribute('aria-current')).toBe('page');
  });

  it('forwards custom message rendering', () => {
    state.messages = [
      { id: 'assistant', role: 'assistant', parts: [{ type: 'text', text: 'Hello' }] },
    ];

    render(<Chat agent="support" renderMessage={(item) => <div>Custom {item.id}</div>} />);

    expect(screen.getByText('Custom assistant')).toBeTruthy();
  });

  it('renders header slot content above the message list', () => {
    state.agents = [{ ...supportAgent, profile: { name: 'Ada' } }];

    state.messages = [
      { id: 'assistant', role: 'assistant', parts: [{ type: 'text', text: 'Hello' }] },
    ];

    render(<Chat agent="support" chatTitle={<div>Agent controls</div>} />);
    const header = screen.getByText('Agent controls');
    const message = screen.getByText('Hello');

    expect(header.compareDocumentPosition(message) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([
    ['an avatar', { name: 'Ada', avatar: '/ada.png', description: 'Answers billing questions' }],
    ['no profile', undefined],
  ])('renders assistant messages without an agent avatar for %s', (_, profile) => {
    state.agents = [{ ...supportAgent, profile }];

    state.messages = [
      { id: 'assistant', role: 'assistant', parts: [{ type: 'text', text: 'Hello' }] },
    ];

    render(<Chat agent="support" />);
    const message = screen.getByText('Hello').closest<HTMLElement>('[data-message]')!;

    expect(message.children).toHaveLength(1);
    expect(message.querySelector('img')).toBeNull();
    expect(message.querySelector('.fb-message__content')?.textContent).toBe('Hello');
  });

  it('submits metadata and updates uncontrolled history', async () => {
    const onChatIdChange = vi.fn();
    render(<Chat {...props} defaultChatId="one" onChatIdChange={onChatIdChange} />);
    fireEvent.click(screen.getByText('Untitled'));

    expect(onChatIdChange).toHaveBeenCalledWith('two');
    expect(screen.getByText('Untitled').getAttribute('aria-current')).toBe('page');

    type('Hello');
    press('Enter');

    await waitFor(() =>
      expect(state.sendMessage).toHaveBeenCalledWith({
        parts: [{ type: 'text', text: 'Hello' }],
        metadata: { source: 'ui' },
      }),
    );
  });

  it('sends a custom context part with every message and shows no chip for it', async () => {
    const context = {
      type: 'data-ticket' as const,
      data: { id: 'T-4', label: 'Ticket T-4' },
    };

    render(<Chat agent="support" contextParts={[context]} />);

    expect(screen.queryByRole('list', { name: 'Context' })).toBeNull();
    expect(screen.queryByText('Ticket T-4')).toBeNull();

    type('Summarise');
    press('Enter');

    await waitFor(() =>
      expect(state.sendMessage).toHaveBeenCalledWith({
        parts: [{ type: 'text', text: 'Summarise' }, context],
        metadata: { source: 'ui' },
      }),
    );

    type('Again');
    press('Enter');

    await waitFor(() =>
      expect(state.sendMessage).toHaveBeenLastCalledWith({
        parts: [{ type: 'text', text: 'Again' }, context],
        metadata: { source: 'ui' },
      }),
    );
  });

  it('sends what the panel shows with each message without a chip in the composer', async () => {
    const context = {
      type: 'data-panel-context' as const,
      data: { kind: 'artifact', id: '7', label: 'Project Planning Draft' },
    };

    render(<Chat agent="support" contextParts={[context]} />);

    expect(screen.queryByRole('list', { name: 'Context' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove Project Planning Draft' })).toBeNull();

    type('Summarise');
    press('Enter');

    await waitFor(() =>
      expect(state.sendMessage).toHaveBeenCalledWith({
        parts: [{ type: 'text', text: 'Summarise' }, context],
        metadata: { source: 'ui' },
      }),
    );

    type('Again');
    press('Enter');

    await waitFor(() =>
      expect(state.sendMessage).toHaveBeenLastCalledWith({
        parts: [{ type: 'text', text: 'Again' }, context],
        metadata: { source: 'ui' },
      }),
    );
  });

  it('shows no chip for a panel pointer with a selection and sends it with the selection', async () => {
    const selected = {
      type: 'data-panel-context' as const,
      data: { kind: 'artifact', id: '2', label: 'Plan', selection: 'Risks paragraph' },
    };

    render(<Chat agent="support" contextParts={[selected]} />);

    expect(screen.queryByRole('list', { name: 'Context' })).toBeNull();

    type('Shorten it');
    press('Enter');

    await waitFor(() =>
      expect(state.sendMessage).toHaveBeenLastCalledWith({
        parts: [{ type: 'text', text: 'Shorten it' }, selected],
        metadata: { source: 'ui' },
      }),
    );
  });

  it('uploads long pasted text and sends it as a pasted file reference', async () => {
    setAdapter('assets');

    state.fetch.mockResolvedValue(
      Response.json({ doc: { id: 'asset-1', filename: 'pasted-1.txt', mimeType: 'text/plain' } }),
    );

    render(<Chat agent="support" />);

    fireEvent.paste(screen.getByRole('textbox'), {
      clipboardData: { getData: () => 'p'.repeat(651) },
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Send' }));

    await waitFor(() =>
      expect(state.sendMessage).toHaveBeenCalledWith({
        parts: [
          {
            type: 'file-reference',
            id: 'asset-1',
            filename: 'Pasted text',
            mediaType: 'text/plain',
            origin: 'paste',
          },
        ],
        metadata: { source: 'ui' },
      }),
    );

    expect(String(state.fetch.mock.calls[0]?.[0])).toBe('/api/assets');
  });

  it("opens the picker without an accept list and names the model that can't read a file", async () => {
    setAdapter('assets');

    state.agents = [
      {
        slug: 'support',
        label: 'Support',
        source: 'config',
        defaultModel: 'openai/gpt-4o',
        models: ['openai/gpt-4o', 'openai/gpt-4o-mini'],
        names: { 'openai/gpt-4o-mini': 'Text Only' },
        inputs: { 'openai/gpt-4o-mini': ['text'] },
      },
    ];

    const { container, rerender } = render(<Chat agent="support" />);

    expect(container.querySelector('input[type="file"]')?.hasAttribute('accept')).toBe(false);

    rerender(<Chat agent="support" model="openai/gpt-4o-mini" />);

    fireEvent.drop(container.querySelector('form') as HTMLFormElement, {
      dataTransfer: {
        types: ['Files'],
        files: [new File([new Uint8Array([0x89, 0x50])], 'photo.png', { type: 'image/png' })],
      },
    });

    const card = await screen.findByRole('group', { name: "photo.png, PNG, won't be sent" });

    expect(card.textContent).toContain("Text Only can't read images.");
    expect(state.fetch).not.toHaveBeenCalled();
  });

  it('submits long pasted text as data-paste without upload storage', async () => {
    render(<Chat agent="support" />);

    fireEvent.paste(screen.getByRole('textbox'), {
      clipboardData: { getData: () => 'p'.repeat(651) },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() =>
      expect(state.sendMessage).toHaveBeenCalledWith({
        parts: [
          {
            type: 'data-paste',
            data: { text: 'p'.repeat(651), filename: expect.stringMatching(/^pasted-\d+\.txt$/) },
          },
        ],
        metadata: { source: 'ui' },
      }),
    );

    expect(state.fetch).not.toHaveBeenCalled();
  });

  it('sends the strict request body for a new chat', async () => {
    render(<Chat agent="support" />);

    expect(await sendTransportMessage()).toEqual({
      clientNonce: expect.any(String),
      messages: [message],
    });
  });

  it('sends the strict request body for an existing chat', async () => {
    render(<Chat agent="support" defaultChatId="chat-1" />);

    expect(await sendTransportMessage()).toEqual({
      clientNonce: expect.any(String),
      messages: [message],
      chatId: 'chat-1',
    });
  });

  it('sends the selected model and reasoning level with the message', async () => {
    render(<Chat agent="support" model="openai/gpt-5" reasoning="high" />);

    expect(await sendTransportMessage()).toEqual({
      clientNonce: expect.any(String),
      messages: [message],
      model: 'openai/gpt-5',
      reasoning: 'high',
    });
  });

  it('carries a server-created chat id into the next turn on the same transport', async () => {
    render(<Chat agent="support" />);
    const chatInit = () => state.options as ChatInit<UIMessage>;
    const transport = chatInit().transport;
    const send = () =>
      transport?.sendMessages({
        trigger: 'submit-message',
        chatId: 'chat',
        messageId: message.id,
        messages: [message],
        abortSignal: undefined,
      });

    state.fetch.mockResolvedValue(
      new Response(new ReadableStream({ start: (controller) => controller.close() }), {
        headers: { 'X-FrogBot-Chat-Id': 'chat-9' },
      }),
    );

    await send();

    expect(JSON.parse(state.fetch.mock.calls[0][1].body as string)).toEqual({
      clientNonce: expect.any(String),
      messages: [message],
    });

    act(() => {
      state.options?.onFinish?.({
        message,
        messages: [message],
        isAbort: false,
        isDisconnect: false,
        isError: false,
      });
    });

    expect(chatInit().transport).toBe(transport);

    await send();

    expect(JSON.parse(state.fetch.mock.calls[1][1].body as string)).toEqual({
      clientNonce: expect.any(String),
      messages: [message],
      chatId: 'chat-9',
    });
  });

  it('broadcasts a delayed refresh after a new chat finishes', async () => {
    vi.useFakeTimers();
    render(<Chat agent="support" />);

    state.fetch.mockResolvedValue(
      new Response(new ReadableStream({ start: (controller) => controller.close() }), {
        headers: { 'X-FrogBot-Chat-Id': 'chat-9' },
      }),
    );

    const transport = (state.options as ChatInit<UIMessage>).transport;

    await transport?.sendMessages({
      trigger: 'submit-message',
      chatId: 'new:support',
      messageId: message.id,
      messages: [message],
      abortSignal: undefined,
    });

    vi.mocked(emitChatMutation).mockClear();

    state.options?.onFinish?.({
      message,
      messages: [message],
      isAbort: false,
      isDisconnect: false,
      isError: false,
    });

    expect(emitChatMutation).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(2_500);

    expect(emitChatMutation).toHaveBeenCalledOnce();

    vi.useRealTimers();
  });

  it('reports controlled changes without replacing the active chat', () => {
    const onChatIdChange = vi.fn();
    render(<Chat {...props} chatId="one" onChatIdChange={onChatIdChange} />);
    fireEvent.click(screen.getByText('Untitled'));

    expect(onChatIdChange).toHaveBeenCalledWith('two');
    expect(screen.getByText('One').getAttribute('aria-current')).toBe('page');
  });

  it('works with only an agent and derives an untitled active chat', () => {
    state.messages = [
      { id: 'user', role: 'user', parts: [{ type: 'text', text: 'Derived conversation title' }] },
    ];

    render(<Chat agent="support" defaultChatId="two" renderSidebar={renderSidebar} />);

    expect(
      screen
        .getByRole('button', { name: 'Derived conversation title' })
        .getAttribute('aria-current'),
    ).toBe('page');
    expect(screen.getByRole('button', { name: 'Send' }).hasAttribute('disabled')).toBe(true);
  });

  it('executes client tools and records their output', async () => {
    state.executeClientTool.mockResolvedValue('complete');
    render(<Chat agent="support" />);

    await state.options?.onToolCall?.({
      toolCall: { dynamic: true, toolName: 'lookup', toolCallId: 'call', input: { id: 1 } },
    });

    expect(state.executeClientTool).toHaveBeenCalledWith('lookup', { id: 1 });
    expect(state.addToolOutput).toHaveBeenCalledWith({
      tool: 'lookup',
      toolCallId: 'call',
      output: 'complete',
    });
  });

  it('does not replace live messages when a new chat ID arrives', async () => {
    state.messages = [
      { id: 'live', role: 'assistant', parts: [{ type: 'text', text: 'Live response' }] },
    ];

    state.fetch.mockResolvedValue(
      new Response('data: {"type":"finish"}\n\n', {
        headers: { 'X-FrogBot-Chat-Id': 'created' },
      }),
    );

    const { rerender } = render(<Chat agent="support" />);
    const transport = (state.options as ChatInit<UIMessage>).transport;

    const stream = await transport?.sendMessages({
      trigger: 'submit-message',
      chatId: 'new:support',
      messageId: undefined,
      messages: state.messages,
      abortSignal: undefined,
    });

    await stream?.pipeTo(new WritableStream());

    state.options?.onFinish?.({
      message: state.messages[0],
      messages: state.messages,
      isAbort: false,
      isDisconnect: false,
      isError: false,
    });

    state.history = {
      messages: [{ id: 'stale', role: 'user', parts: [{ type: 'text', text: 'Stale history' }] }],
      queued: [],
      loadedChatId: 'created',
      loading: false,
    };

    rerender(<Chat agent="support" />);

    expect(state.setMessages).not.toHaveBeenCalled();
    expect(state.refresh).toHaveBeenCalledOnce();
  });

  it('refreshes history after rename and delete', async () => {
    state.messages = [{ id: 'old', role: 'user', parts: [{ type: 'text', text: 'Old chat' }] }];

    state.fetch.mockImplementation((input) =>
      Promise.resolve(
        String(input).startsWith('/api/messages?')
          ? Response.json({ docs: [] })
          : Response.json({}),
      ),
    );

    render(
      <Chat
        agent="support"
        defaultChatId="one"
        renderSidebar={(context) => (
          <>
            {context.chats.map((chat) => {
              const actions = context.actions(chat);

              return (
                <div key={chat.id}>
                  <button onClick={() => void actions.rename?.('Renamed')}>Rename {chat.id}</button>
                  <button onClick={() => void actions.delete?.()}>Delete {chat.id}</button>
                </div>
              );
            })}
          </>
        )}
      />,
    );

    fireEvent.click(screen.getByText('Rename one'));
    await waitFor(() => expect(state.refresh).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByText('Delete one'));
    await waitFor(() => expect(state.refresh).toHaveBeenCalledTimes(2));

    expect(state.setMessages).toHaveBeenCalledWith([]);
  });

  it('emits one chat mutation per rename, branch and delete', async () => {
    state.messages = [
      { id: 'assistant', role: 'assistant', parts: [{ type: 'text', text: 'Hello' }] },
    ];

    state.fetch.mockImplementation((input) =>
      Promise.resolve(
        String(input).startsWith('/api/messages?')
          ? Response.json({ docs: [] })
          : String(input) === '/api/frogbot/chat/branch'
            ? Response.json({ chatId: 'branched' })
            : Response.json({}),
      ),
    );

    render(
      <Chat
        agent="support"
        defaultChatId="one"
        renderSidebar={(context) => (
          <>
            <button onClick={() => void context.actions(context.chats[0]).rename?.('Renamed')}>
              Rename
            </button>
            <button onClick={() => void context.actions(context.chats[0]).delete?.()}>
              Delete
            </button>
          </>
        )}
      />,
    );

    fireEvent.click(screen.getByText('Rename'));
    await waitFor(() => expect(emitChatMutation).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Branch' }));
    await waitFor(() => expect(emitChatMutation).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByText('Delete'));
    await waitFor(() => expect(emitChatMutation).toHaveBeenCalledTimes(3));
  });

  it('notes a reply that stopped on length, and keeps its copy and branch actions', () => {
    state.messages = [
      {
        id: 'cut',
        role: 'assistant',
        parts: [{ type: 'text', text: 'four hundred twenty-three\nfour hund' }],
        metadata: { finishReason: 'length' },
      },
      {
        id: 'done',
        role: 'assistant',
        parts: [{ type: 'text', text: 'FINISHED' }],
        metadata: { finishReason: 'stop' },
      },
    ];

    render(<Chat agent="support" defaultChatId="one" />);

    const notices = screen.getAllByText("This reply stopped at the model's length limit.");

    expect(notices).toHaveLength(1);

    const cut = notices[0].closest('.fb-message')!;

    expect(cut.textContent).toContain('four hund');
    expect(within(cut as HTMLElement).getByRole('button', { name: 'Copy' })).toBeTruthy();
    expect(within(cut as HTMLElement).getByRole('button', { name: 'Branch' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Copy' })).toHaveLength(2);
  });

  it('hides branch, attach and row actions the adapter does not provide', () => {
    const actions = vi.fn();

    setAdapter(undefined, ['uploadAttachment', 'branchChat', 'renameChat', 'deleteChat']);

    state.messages = [
      { id: 'assistant', role: 'assistant', parts: [{ type: 'text', text: 'Hello' }] },
    ];

    render(
      <Chat
        agent="support"
        defaultChatId="one"
        renderSidebar={(context) => {
          actions(context.actions(context.chats[0]));

          return null;
        }}
      />,
    );

    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Branch' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add files' })).toBeNull();
    expect(actions).toHaveBeenLastCalledWith({ rename: undefined, delete: undefined });
  });

  it('treats an explicit undefined chatId as controlled and clears the conversation', async () => {
    state.messages = [{ id: 'old', role: 'user', parts: [{ type: 'text', text: 'Old chat' }] }];
    const onChatIdChange = vi.fn();
    const { rerender } = render(
      <Chat agent="support" chatId="one" onChatIdChange={onChatIdChange} />,
    );

    state.setMessages.mockClear();
    rerender(<Chat agent="support" chatId={undefined} onChatIdChange={onChatIdChange} />);
    await waitFor(() => expect(state.setMessages).toHaveBeenCalledWith([]));

    expect(onChatIdChange).not.toHaveBeenCalled();
  });

  it('retains the active chat and messages when the agent changes', () => {
    state.messages = [{ id: 'old', role: 'user', parts: [{ type: 'text', text: 'Old agent' }] }];
    const onChatIdChange = vi.fn();
    const { rerender } = render(
      <Chat agent="support" defaultChatId="one" onChatIdChange={onChatIdChange} />,
    );

    state.setMessages.mockClear();
    rerender(<Chat agent="sales" defaultChatId="one" onChatIdChange={onChatIdChange} />);

    expect(state.setMessages).not.toHaveBeenCalled();
    expect(onChatIdChange).not.toHaveBeenCalled();
    expect(screen.getByText('Old agent')).toBeTruthy();
  });

  it('keeps every other row’s actions while a reply streams', () => {
    state.status = 'streaming';

    state.messages = [
      { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'First' }] },
      { id: 'a1', role: 'assistant', parts: [{ type: 'text', text: 'Answer' }] },
      { id: 'u2', role: 'user', parts: [{ type: 'text', text: 'Second' }] },
      {
        id: 'a2',
        role: 'assistant',
        parts: [{ type: 'text', text: 'Stream', state: 'streaming' }],
      },
    ];

    const { container } = render(<Chat {...props} />);

    const actions = (id: string) =>
      container.querySelector(`[data-message-id="${id}"] .fb-message__actions`);

    expect(actions('u1')).not.toBeNull();
    expect(actions('a1')).not.toBeNull();
    expect(actions('u2')).not.toBeNull();
    expect(actions('a2')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('pulses the working logo below the thread for the whole run', () => {
    state.status = 'submitted';
    state.messages = [message];

    const { container, rerender } = render(<Chat {...props} />);

    const working = () => container.querySelector<HTMLElement>('.fb-working')!;
    const content = container.querySelector('.fb-message-list__content')!;

    expect(content.lastElementChild).toBe(working());
    expect(container.querySelectorAll('.fb-message-list__item')).toHaveLength(1);
    expect(working().hasAttribute('data-active')).toBe(true);
    expect(working().querySelector('[role=status]')?.textContent).toBe('Working');
    expect(screen.queryByText('Thinking')).toBeNull();

    state.status = 'streaming';

    state.messages = [
      message,
      {
        id: 'a1',
        role: 'assistant',
        parts: [{ type: 'step-start' }, { type: 'text', text: 'Hi', state: 'streaming' }],
      },
    ];

    rerender(<Chat {...props} />);

    expect(working().hasAttribute('data-active')).toBe(true);
    expect(content.lastElementChild).toBe(working());

    state.status = 'ready';
    rerender(<Chat {...props} />);

    expect(working().hasAttribute('data-active')).toBe(false);
    expect(working().hasAttribute('aria-hidden')).toBe(false);
    expect(working().textContent).toBe('');
  });

  it('counts the turn below the thread, hiding it under answer text and pausing for an approval', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);

    const time = () => container.querySelector('.fb-working__time')?.textContent;
    const reply = (parts: UIMessage['parts']): UIMessage => ({
      id: 'a1',
      role: 'assistant',
      parts,
    });

    const close = {
      type: 'dynamic-tool',
      toolName: 'close_ticket',
      toolCallId: 'call-1',
      input: {},
    } as const;

    state.status = 'submitted';
    state.messages = [message];

    const { container, rerender } = render(<Chat {...props} />);

    expect(time()).toBe('0s');

    act(() => {
      vi.advanceTimersByTime(5000);
    });

    state.status = 'ready';

    state.messages = [
      message,
      reply([{ ...close, state: 'approval-requested', approval: { id: 'ap-1' } }]),
    ];

    rerender(<Chat {...props} />);

    expect(time()).toBeUndefined();

    act(() => {
      vi.advanceTimersByTime(20_000);
    });

    state.messages = [
      message,
      reply([{ ...close, state: 'approval-responded', approval: { id: 'ap-1', approved: true } }]),
    ];

    rerender(<Chat {...props} />);
    state.status = 'submitted';
    rerender(<Chat {...props} />);

    expect(time()).toBe('5s');

    act(() => {
      vi.advanceTimersByTime(2000);
    });

    state.status = 'streaming';

    state.messages = [
      message,
      reply([
        { ...close, state: 'output-available', output: 'closed' },
        { type: 'text', text: 'Closed.', state: 'streaming' },
      ]),
    ];

    rerender(<Chat {...props} />);

    expect(time()).toBeUndefined();
    expect(container.querySelector('.fb-working [role=status]')?.textContent).toBe('Working');

    state.status = 'ready';
    rerender(<Chat {...props} />);

    expect(container.querySelector('.fb-working')?.textContent).toBe('');
  });

  it('does not restart the counter when an automatic client tool continues the turn', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);

    const time = () => container.querySelector('.fb-working__time')?.textContent;
    const reply = (parts: UIMessage['parts']): UIMessage => ({
      id: 'a1',
      role: 'assistant',
      parts,
    });

    const read = {
      type: 'dynamic-tool',
      toolName: 'read_page',
      toolCallId: 'call-1',
      input: {},
    } as const;

    state.status = 'submitted';
    state.messages = [message];

    const { container, rerender } = render(<Chat {...props} />);

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    state.status = 'streaming';
    state.messages = [message, reply([{ ...read, state: 'input-available' }])];
    rerender(<Chat {...props} />);

    act(() => {
      vi.advanceTimersByTime(4000);
    });

    expect(time()).toBe('7s');

    state.messages = [message, reply([{ ...read, state: 'output-available', output: 'page' }])];
    rerender(<Chat {...props} />);
    state.status = 'ready';
    rerender(<Chat {...props} />);
    state.status = 'submitted';
    rerender(<Chat {...props} />);

    expect(time()).toBe('7s');
  });

  it.each([
    [
      'stop',
      'ready',
      (): void => void fireEvent.click(screen.getByRole('button', { name: 'Stop' })),
    ],
    ['error', 'error', (): void => undefined],
  ] as const)(
    'ends the turn on %s with a tool still running, so a retry counts from 0s',
    (_, status, end) => {
      vi.useFakeTimers();
      vi.setSystemTime(0);

      const time = () => container.querySelector('.fb-working__time')?.textContent;
      const running: UIMessage = {
        id: 'a1',
        role: 'assistant',
        parts: [
          {
            type: 'dynamic-tool',
            toolName: 'search',
            toolCallId: 't1',
            state: 'input-available',
            input: {},
          },
        ],
      };

      state.status = 'streaming';
      state.messages = [message, running];

      const { container, rerender } = render(<Chat {...props} />);

      act(() => {
        vi.advanceTimersByTime(7000);
      });

      end();
      state.status = status;
      rerender(<Chat {...props} />);

      act(() => {
        vi.advanceTimersByTime(30_000);
      });

      state.status = 'submitted';
      state.messages = [message, running];
      rerender(<Chat {...props} />);

      expect(time()).toBe('0s');
    },
  );

  it('uses the agent avatar, then the icon prop, then the FrogBot favicon as the working logo', () => {
    state.messages = [message];

    const logo = () => document.querySelector('.fb-working__logo')!;

    const { rerender } = render(<Chat {...props} />);

    expect(logo().querySelector('svg')).not.toBeNull();

    rerender(<Chat {...props} icon={<span className="own-icon" />} />);

    expect(logo().querySelector('.own-icon')).not.toBeNull();

    state.agents = [{ ...supportAgent, profile: { name: 'Ada', avatar: '/ada.png' } }];
    rerender(<Chat {...props} icon={<span className="own-icon" />} />);

    expect(logo().querySelector('img')?.getAttribute('src')).toBe('/ada.png');
    expect(logo().querySelector('.own-icon')).toBeNull();
  });

  it('stops and renders injected abort and stream error content', () => {
    state.status = 'streaming';
    state.error = new Error('Stream failed');
    render(<Chat {...props} />);

    expect(screen.getByText('Stream failed')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));

    expect(state.stop).toHaveBeenCalledOnce();
    expect(screen.getByText('Aborted')).toBeTruthy();
  });

  it('stops the running turn on the server by its id, and ignores one that already ended', async () => {
    const onError = vi.fn();

    state.status = 'streaming';

    state.fetch.mockResolvedValue(
      Response.json({ code: 'turn.not-running', status: 409 }, { status: 409 }),
    );

    render(<Chat {...props} chatId="chat-1" onError={onError} />);

    act(() => {
      state.options?.onData?.({ type: 'data-turn', data: { turnId: 'turn-1' } });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));

    expect(state.stop).toHaveBeenCalledOnce();

    await waitFor(() => expect(state.fetch).toHaveBeenCalled());

    const [url, init] = state.fetch.mock.calls[0] as [string, RequestInit];

    expect(url).toMatch(/\/agents\/support\/chats\/chat-1\/stop$/);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ turnId: 'turn-1' });

    await Promise.resolve();

    expect(onError).not.toHaveBeenCalled();
  });

  describe('Stop before the reply starts', () => {
    const stops = () =>
      state.fetch.mock.calls.filter(([url]) => String(url).endsWith('/stop')) as [
        string,
        RequestInit,
      ][];

    function send(headers: Promise<Record<string, string>>) {
      const reading = new AbortController();

      state.status = 'submitted';
      state.stop.mockImplementation(() => reading.abort());

      state.fetch.mockImplementation(async (url: string) =>
        url.endsWith('/stop')
          ? Response.json({ status: 'stopping' }, { status: 202 })
          : new Response(new ReadableStream(), { headers: await headers }),
      );

      render(<Chat {...props} chatId={undefined} />);

      return state.options?.transport?.sendMessages({
        chatId: 'runtime-1',
        messageId: undefined,
        messages: [message],
        trigger: 'submit-message',
        abortSignal: reading.signal,
      });
    }

    it('stops reading at once, and stops the turn on the server once it is named', async () => {
      const headers = Promise.withResolvers<Record<string, string>>();
      const sent = send(headers.promise);

      await waitFor(() => expect(state.fetch).toHaveBeenCalled());

      fireEvent.click(screen.getByRole('button', { name: 'Stop' }));

      await expect(sent).rejects.toMatchObject({ name: 'AbortError' });
      expect(state.stop).toHaveBeenCalledOnce();
      expect(screen.getByText('Aborted')).toBeTruthy();
      expect(stops()).toHaveLength(0);

      headers.resolve({ 'X-FrogBot-Chat-Id': 'chat-9', 'X-FrogBot-Turn-Id': 'turn-9' });

      await waitFor(() => expect(stops()).toHaveLength(1));

      expect(stops()[0][0]).toMatch(/\/agents\/support\/chats\/chat-9\/stop$/);
      expect(JSON.parse(stops()[0][1].body as string)).toEqual({ turnId: 'turn-9' });
    });

    it('uses the turn the headers name, before its first part arrives', async () => {
      await send(Promise.resolve({ 'X-FrogBot-Chat-Id': 'chat-9', 'X-FrogBot-Turn-Id': 'turn-9' }));

      fireEvent.click(screen.getByRole('button', { name: 'Stop' }));

      await waitFor(() => expect(stops()).toHaveLength(1));

      expect(state.stop).toHaveBeenCalledOnce();
    });
  });

  it('reports a failed turn through onError with a displayable message', () => {
    const onError = vi.fn();

    render(<Chat {...props} onError={onError} />);
    act(() => state.options?.onError?.(new Error('The AI provider rejected the API key.')));

    expect(onError).toHaveBeenCalledOnce();
    expect(onError.mock.calls[0][0].message).toBe('The AI provider rejected the API key.');
  });

  it('reports the server message of a rejected turn request', async () => {
    const onError = vi.fn();

    render(<Chat {...props} onError={onError} />);
    act(() => state.options?.onError?.(turnRequestError('turn.selection-unavailable')));

    await waitFor(() => expect(onError).toHaveBeenCalledOnce());

    expect(onError.mock.calls[0][0].message).toBe('The selected model is unavailable.');
  });

  it('does not report turn conflicts that recover silently', async () => {
    const onError = vi.fn();

    render(<Chat {...props} onError={onError} />);
    act(() => state.options?.onError?.(turnRequestError('turn.already-settled')));

    await waitFor(() => expect(state.clearError).toHaveBeenCalledOnce());

    expect(onError).not.toHaveBeenCalled();
  });

  it('renders a default inline error without errorContent', () => {
    state.error = turnRequestError('turn.selection-unavailable');

    render(<Chat agent="support" />);

    expect(screen.getByRole('alert').textContent).toBe('The selected model is unavailable.');
  });

  it('renders no inline error when errorContent is false', () => {
    state.error = new Error('Stream failed');

    render(<Chat agent="support" errorContent={false} />);

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows a running call’s live output and forgets it when the turn ends', () => {
    vi.useFakeTimers();

    state.status = 'streaming';

    state.messages = [
      message,
      {
        id: 'a1',
        role: 'assistant',
        parts: [
          {
            type: 'dynamic-tool',
            toolName: 'run_build',
            toolCallId: 'call-1',
            state: 'input-available',
            input: {},
          },
        ],
      },
    ];

    render(<Chat {...props} />);

    act(() => {
      state.options?.onData?.({
        type: 'data-tool-output',
        data: { toolCallId: 'call-1', offset: 0, delta: 'line 1\n' },
      });

      vi.advanceTimersByTime(100);
    });

    expect(screen.getByRole('log', { name: 'Live output' }).textContent).toBe('line 1\n');

    act(() =>
      state.options?.onFinish?.({
        message,
        messages: [message],
        isAbort: false,
        isDisconnect: false,
        isError: false,
      }),
    );

    expect(screen.queryByRole('log', { name: 'Live output' })).toBeNull();

    vi.useRealTimers();
  });
});

describe('Chat /compact', () => {
  const options = () => screen.queryAllByRole('option').map((option) => option.textContent ?? '');

  beforeEach(() => {
    state.status = 'ready';
    state.error = undefined;
    state.messages = [message];
    state.commands = [];
    state.setMessages.mockReset();
    state.fetch.mockReset();
    state.history = { messages: [], queued: [], loadedChatId: undefined, loading: false };
    state.agents = [];
    state.toolRenderers = [];
    setAdapter();
  });

  it('compacts the open chat, shows a running part, then reloads its messages', async () => {
    state.fetch.mockImplementation((input) =>
      Promise.resolve(
        String(input).startsWith('/api/messages?')
          ? Response.json({ docs: [] })
          : Response.json({ message: {} }),
      ),
    );

    render(<Chat agent="support" defaultChatId="one" />);

    type('/comp');

    await waitFor(() =>
      expect(options()).toEqual(['/compactCompact: Summarize older messages to make room']),
    );

    press('Enter');

    await waitFor(() => expect(state.setMessages).toHaveBeenCalledTimes(2));

    const [url, init] = state.fetch.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/api/frogbot/chat/compact');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ chatId: 'one' });
    expect(state.setMessages.mock.calls[0][0]).toEqual([
      message,
      {
        id: expect.stringMatching(/^compaction-/),
        role: 'assistant',
        parts: [
          {
            type: 'data-compaction',
            id: expect.stringMatching(/^compaction-/),
            data: { status: 'running', reason: 'manual' },
          },
        ],
      },
    ]);
    expect(String(state.fetch.mock.calls[1][0])).toMatch(/^\/api\/messages\?/);
    expect(state.setMessages.mock.calls[1][0]).toEqual([]);
  });

  it('keeps the provider commands next to /compact', async () => {
    state.commands = [{ id: 'clear', title: 'Clear chat', execute: vi.fn() }];

    render(<Chat agent="support" defaultChatId="one" />);

    type('/');

    await waitFor(() =>
      expect(options()).toEqual([
        '/clearClear chat',
        '/compactCompact: Summarize older messages to make room',
      ]),
    );
  });

  it.each([
    ['without an open chat', () => render(<Chat agent="support" />)],
    [
      'while a reply runs',
      () => {
        state.status = 'streaming';

        return render(<Chat agent="support" defaultChatId="one" />);
      },
    ],
    [
      'while a decision waits',
      () => {
        state.toolRenderers = [{ kind: 'question', render: Question }];
        state.messages = [message, questionMessage('input-available')];

        return render(<Chat agent="support" defaultChatId="one" />);
      },
    ],
    [
      'when the adapter cannot compact',
      () => {
        setAdapter(undefined, ['uploadAttachment', 'compactChat']);

        return render(<Chat agent="support" defaultChatId="one" />);
      },
    ],
  ])('offers no /compact %s', async (_, renderChat) => {
    state.commands = [{ id: 'clear', title: 'Clear chat', execute: vi.fn() }];

    renderChat();

    type('/');

    await waitFor(() => expect(options()).toEqual(['/clearClear chat']));
  });
});

function composer(container: HTMLElement) {
  return container.querySelector<HTMLFormElement>('.fb-composer');
}

function Question({ addToolOutput, part, placement }: ToolRendererProps) {
  return (
    <div data-testid={`question-${part.state}`} data-placement={placement}>
      {addToolOutput && (
        <button type="button" onClick={() => void addToolOutput({ answer: 'Staging' })}>
          Answer
        </button>
      )}
    </div>
  );
}

function questionMessage(state: 'input-available' | 'output-available'): UIMessage {
  return {
    id: 'assistant-1',
    role: 'assistant',
    parts: [
      {
        type: 'dynamic-tool',
        toolName: 'question',
        toolCallId: 'call-1',
        state,
        input: {},
        ...(state === 'output-available' ? { output: { answer: 'Staging' } } : {}),
      } as UIMessage['parts'][number],
    ],
  };
}

describe('Chat dock', () => {
  beforeEach(() => {
    state.status = 'ready';
    state.error = undefined;
    state.messages = [];
    state.sendMessage.mockReset();
    state.addToolOutput.mockReset();
    state.history = { messages: [], queued: [], loadedChatId: undefined, loading: false };
    state.agents = [];
    state.toolRenderers = [];
    setAdapter();
  });

  it('changes nothing without a dock slot', () => {
    const { container } = render(<Chat agent="support" />);

    expect(container.querySelector('.fb-chat__dock')).toBeNull();
    expect(composer(container)?.hidden).toBe(false);
  });

  it('renders the dock slot between the queued list and the composer', () => {
    state.history = {
      messages: [message],
      queued: [{ id: 'queued-1', role: 'user', parts: [{ type: 'text', text: 'Later' }] }],
      loadedChatId: 'one',
      loading: false,
    };

    const { container } = render(
      <Chat agent="support" defaultChatId="one" dockSlot={<div>Plan card</div>} />,
    );

    const dock = container.querySelector('.fb-chat__dock') as HTMLElement;
    const queued = container.querySelector('.fb-chat__queued') as HTMLElement;
    const form = composer(container) as HTMLFormElement;

    expect(dock.parentElement?.className).toBe('fb-chat__composer');
    expect(dock.textContent).toBe('Plan card');
    expect(queued.compareDocumentPosition(dock) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(dock.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(form.hidden).toBe(false);
  });

  it('renders a dock card with a header, content and footer', () => {
    const { container } = render(
      <ChatDock header="Allow edit?" footer={<button type="button">Allow</button>}>
        Edit src/index.ts
      </ChatDock>,
    );

    const dock = container.querySelector('.fb-chat-dock') as HTMLElement;

    expect([...dock.children].map((child) => [child.className, child.textContent])).toEqual([
      ['fb-chat-dock__header', 'Allow edit?'],
      ['fb-chat-dock__content', 'Edit src/index.ts'],
      ['fb-chat-dock__footer', 'Allow'],
    ]);
  });

  it('hides the composer while the dock blocks and keeps its text', () => {
    const { container, rerender } = render(<Chat agent="support" />);

    type('Half a thought');

    rerender(<Chat agent="support" dockSlot={<div>Allow?</div>} dockBlocking />);

    expect(composer(container)?.hidden).toBe(true);

    rerender(<Chat agent="support" dockSlot={<div>Allow?</div>} />);

    expect(composer(container)?.hidden).toBe(false);
    expect(composerText()).toBe('Half a thought');
  });

  it('shows a waiting question in the transcript, not the dock, and keeps the composer', () => {
    state.toolRenderers = [{ kind: 'question', render: Question }];
    state.messages = [message, questionMessage('input-available')];

    const { container } = render(<Chat agent="support" dockSlot={<div>Plan card</div>} />);

    type('Keep the existing image, too');

    const dock = container.querySelector('.fb-chat__dock') as HTMLElement;
    const question = screen.getByTestId('question-input-available');

    expect(dock.textContent).toBe('Plan card');
    expect(screen.getAllByTestId('question-input-available')).toHaveLength(1);
    expect(container.querySelector('.fb-message-list')?.contains(question)).toBe(true);
    expect(question.closest('[data-waiting-tool-call]')?.getAttribute('tabindex')).toBe('-1');
    expect(composer(container)?.hidden).toBe(false);
    expect(composerText()).toBe('Keep the existing image, too');

    fireEvent.click(screen.getByRole('button', { name: 'Answer' }));

    expect(state.addToolOutput).toHaveBeenCalledWith({
      tool: 'question',
      toolCallId: 'call-1',
      output: { answer: 'Staging' },
    });
  });

  it('shows a waiting question in the composer’s place when its tool has position composer', () => {
    state.agents = [{ ...supportAgent, composerTools: ['question'] }];
    state.toolRenderers = [{ kind: 'question', render: Question }];
    state.messages = [message];

    const { container, rerender } = render(<Chat agent="support" />);

    type('Keep the existing image, too');
    state.messages = [message, questionMessage('input-available')];
    rerender(<Chat agent="support" />);

    const dock = container.querySelector('.fb-chat__dock') as HTMLElement;
    const question = screen.getByTestId('question-input-available');

    expect(screen.getAllByTestId('question-input-available')).toHaveLength(1);
    expect(dock.contains(question)).toBe(true);
    expect(question.getAttribute('data-placement')).toBe('composer');
    expect(container.querySelector('[data-waiting-tool-call]')).toBeNull();
    expect(composer(container)?.hidden).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Answer' }));

    expect(state.addToolOutput).toHaveBeenCalledWith({
      tool: 'question',
      toolCallId: 'call-1',
      output: { answer: 'Staging' },
    });

    state.messages = [message, questionMessage('output-available')];
    rerender(<Chat agent="support" />);

    const answered = screen.getByTestId('question-output-available');

    expect(container.querySelector('.fb-chat__dock')).toBeNull();
    expect(container.querySelector('.fb-message-list')?.contains(answered)).toBe(true);
    expect(composer(container)?.hidden).toBe(false);
    expect(composerText()).toBe('Keep the existing image, too');
  });

  it('shows the waiting placeholder until the call settles, then the app’s own', () => {
    state.toolRenderers = [{ kind: 'question', render: Question }];
    state.messages = [message, questionMessage('input-available')];

    const { rerender } = render(<Chat agent="support" placeholder="Ask anything" />);

    expect(composerInput().getAttribute('aria-placeholder')).toBe(
      'Answer above, or add a follow-up',
    );

    state.messages = [message, questionMessage('output-available')];
    rerender(<Chat agent="support" placeholder="Ask anything" />);

    expect(composerInput().getAttribute('aria-placeholder')).toBe('Ask anything');
  });

  it('leaves focus in the composer when a card appears while typing', () => {
    state.toolRenderers = [{ kind: 'question', render: Question }];
    state.messages = [message];

    const { rerender } = render(<Chat agent="support" />);

    type('Half a thought');
    act(() => composerInput().focus());

    state.messages = [message, questionMessage('input-available')];
    rerender(<Chat agent="support" />);

    expect(document.activeElement).toBe(composerInput());
    expect(composerText()).toBe('Half a thought');
  });

  it('shows a pending card once after a reload', () => {
    state.toolRenderers = [{ kind: 'question', render: Question }];

    state.history = {
      messages: [message, questionMessage('input-available')],
      queued: [],
      loadedChatId: 'one',
      loading: false,
    };

    state.messages = [message, questionMessage('input-available')];

    const { container, rerender } = render(<Chat agent="support" defaultChatId="one" />);

    rerender(<Chat agent="support" defaultChatId="one" />);

    expect(screen.getAllByTestId('question-input-available')).toHaveLength(1);
    expect(container.querySelectorAll('[data-waiting-tool-call]')).toHaveLength(1);
    expect(container.querySelector('.fb-chat__dock')).toBeNull();
  });

  it('shows an answered question inline only and brings the composer back', () => {
    state.toolRenderers = [{ kind: 'question', render: Question }];
    state.messages = [message, questionMessage('output-available')];

    const { container } = render(<Chat agent="support" />);

    const question = screen.getByTestId('question-output-available');

    expect(container.querySelector('.fb-chat__dock')).toBeNull();
    expect(container.querySelector('.fb-message-list')?.contains(question)).toBe(true);
    expect(composer(container)?.hidden).toBe(false);
  });

  it('treats a client tool call with no renderer as running, not as a decision', () => {
    state.messages = [message, questionMessage('input-available')];

    const { container } = render(<Chat agent="support" placeholder="Ask anything" />);

    expect(container.querySelector('.fb-chat__dock')).toBeNull();
    expect(container.querySelector('.fb-message-list [data-part="tool"]')).toBeTruthy();
    expect(container.querySelector('[data-waiting-tool-call]')).toBeNull();
    expect(composer(container)?.hidden).toBe(false);
    expect(composerInput().getAttribute('aria-placeholder')).toBe('Ask anything');
  });

  it('keeps a call left waiting by a stopped turn inline', () => {
    state.status = 'streaming';
    state.toolRenderers = [{ kind: 'question', render: Question }];
    state.messages = [message, questionMessage('input-available')];

    const { container, rerender } = render(<Chat {...props} />);

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    state.status = 'ready';
    rerender(<Chat {...props} />);

    expect(container.querySelector('.fb-chat__dock')).toBeNull();
    expect(composer(container)?.hidden).toBe(false);
  });

  it('settles a call a stop cut off as the server stores it, so the next turn keeps it Stopped', () => {
    const call = {
      type: 'dynamic-tool',
      toolName: 'bash',
      toolCallId: 'call-1',
      state: 'input-available',
      input: { command: 'sleep 60' },
    } as const;

    const reply: UIMessage = { id: 'assistant-1', role: 'assistant', parts: [call] };

    state.status = 'streaming';
    state.messages = [message, reply];
    state.setMessages.mockClear();

    render(<Chat {...props} />);

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));

    act(() =>
      state.options?.onFinish?.({
        message: reply,
        messages: [message, reply],
        isAbort: true,
        isDisconnect: false,
        isError: false,
      }),
    );

    const update = state.setMessages.mock.calls
      .map(([argument]) => argument)
      .find((argument) => typeof argument === 'function') as (messages: UIMessage[]) => UIMessage[];

    expect(update([message, reply])).toEqual([
      message,
      {
        ...reply,
        parts: [
          {
            ...call,
            state: 'output-error',
            errorText: 'Interrupted before the tool call completed.',
            toolMetadata: { interrupted: true },
          },
        ],
      },
    ]);
  });

  it('keeps a call left waiting by a failed turn inline', () => {
    state.status = 'error';
    state.error = new Error('Turn failed');
    state.toolRenderers = [{ kind: 'question', render: Question }];
    state.messages = [message, questionMessage('input-available')];

    const { container } = render(<Chat {...props} />);

    expect(container.querySelector('.fb-chat__dock')).toBeNull();
    expect(composer(container)?.hidden).toBe(false);
  });
});

describe('Chat tool approval', () => {
  const approvalMessage = (approval: Record<string, unknown>): UIMessage => ({
    id: 'assistant-1',
    role: 'assistant',
    parts: [
      { type: 'step-start' },
      {
        type: 'dynamic-tool',
        toolName: 'close_ticket',
        toolCallId: 'call-1',
        state: 'approval-requested',
        input: { ticket: 'T-1' },
        approval: { id: 'approval-1', ...approval },
      },
    ],
  });

  beforeEach(() => {
    state.status = 'ready';
    state.error = undefined;
    state.messages = [];
    state.addToolApprovalResponse.mockReset();
    state.fetch.mockReset();
    state.history = { messages: [], queued: [], loadedChatId: undefined, loading: false };
    state.agents = [];
    state.toolRenderers = [];
    setAdapter();
  });

  it('shows a waiting approval in the composer’s place for a tool the manifest lists in composerTools', () => {
    state.agents = [{ ...supportAgent, composerTools: ['close_ticket'] }];
    state.messages = [message, approvalMessage({ requestReason: 'Closes for good.' })];

    const { container } = render(<Chat agent="support" />);
    const dock = container.querySelector('.fb-chat__dock') as HTMLElement;

    expect(within(dock).getByText('Closes for good.')).toBeTruthy();
    expect(container.querySelectorAll('[data-part="tool"]')).toHaveLength(1);
    expect(container.querySelector('.fb-message-list [data-part="tool"]')).toBeNull();
    expect(composer(container)?.hidden).toBe(true);
  });

  it.each(['crm_admin_reset', 'crm_notes', 'crm_search'])(
    'keeps a waiting %s approval inline when composerTools names other tools only',
    (toolName) => {
      state.agents = [{ ...supportAgent, composerTools: ['crm_*', 'crm_delete_contact'] }];

      state.messages = [
        message,
        {
          id: 'assistant-1',
          role: 'assistant',
          parts: [
            { type: 'step-start' },
            {
              type: 'dynamic-tool',
              toolName,
              toolCallId: 'call-1',
              state: 'approval-requested',
              input: { ticket: 'T-1' },
              approval: { id: 'approval-call-1' },
            },
          ],
        },
      ];

      const { container } = render(<Chat agent="support" />);

      expect(container.querySelector('.fb-chat__dock')).toBeNull();
      expect(container.querySelector('.fb-message-list [data-status="awaiting"]')).toBeTruthy();
      expect(composer(container)?.hidden).toBe(false);
    },
  );

  it('shows a waiting approval with its reason in the transcript, keeps the composer, and approves', async () => {
    state.messages = [message, approvalMessage({ requestReason: 'Closes for good.' })];

    const { container } = render(<Chat agent="support" />);
    const transcript = container.querySelector('.fb-message-list') as HTMLElement;

    expect(transcript.querySelector('[data-status="awaiting"]')).toBeTruthy();
    expect(within(transcript).getByText('Closes for good.')).toBeTruthy();
    expect(container.querySelectorAll('[data-part="tool"]')).toHaveLength(1);
    expect(container.querySelector('.fb-chat__dock')).toBeNull();
    expect(composer(container)?.hidden).toBe(false);

    fireEvent.click(within(transcript).getByRole('button', { name: 'Approve' }));

    await waitFor(() =>
      expect(state.addToolApprovalResponse).toHaveBeenCalledWith({
        id: 'approval-1',
        approved: true,
        reason: undefined,
      }),
    );

    const answered = approvalMessage({ approved: true });

    Object.assign(answered.parts[1], { state: 'approval-responded' });

    expect(state.options?.sendAutomaticallyWhen?.({ messages: [message, answered] })).toBe(true);
  });

  it('queues a follow-up while an approval waits, and never approves or denies it', async () => {
    state.sendMessage.mockClear();
    state.messages = [message, approvalMessage({})];

    render(<Chat agent="support" />);

    type('Keep the existing image, too');
    press('Enter');

    await waitFor(() => expect(composerText()).toBe(''));

    const queued = screen.getByRole('list', { name: 'Queued messages' });

    expect(within(queued).getByText('Keep the existing image, too')).toBeTruthy();
    expect(within(queued).queryByRole('button', { name: 'Send now' })).toBeNull();
    expect(screen.queryByRole('button', { name: /stop/i })).toBeNull();
    expect(state.sendMessage).not.toHaveBeenCalled();
    expect(state.addToolApprovalResponse).not.toHaveBeenCalled();
    expect(state.fetch).not.toHaveBeenCalled();
    expect(document.querySelector('[data-status="awaiting"]')).toBeTruthy();
  });

  it('never declines on Esc: in the composer nothing happens, in the card focus returns', async () => {
    state.messages = [message, approvalMessage({})];

    render(<Chat agent="support" />);

    press('Escape');

    const approve = screen.getByRole('button', { name: 'Approve' });

    act(() => approve.focus());
    fireEvent.keyDown(approve, { key: 'Escape' });

    await waitFor(() => expect(document.activeElement).toBe(composerInput()));

    expect(state.addToolApprovalResponse).not.toHaveBeenCalled();
    expect(state.fetch).not.toHaveBeenCalled();
    expect(document.querySelector('[data-status="awaiting"]')).toBeTruthy();
  });

  it('shows Stopped in place for an approval a stop cut off, with no waiting cue', () => {
    state.messages = [message, approvalMessage({})];

    const { container, rerender } = render(<Chat {...props} />);

    expect(container.querySelector('[data-waiting-tool-call]')).toBeTruthy();

    state.messages = [
      message,
      {
        ...approvalMessage({}),
        parts: [
          { type: 'step-start' },
          {
            type: 'dynamic-tool',
            toolName: 'close_ticket',
            toolCallId: 'call-1',
            state: 'output-error',
            input: { ticket: 'T-1' },
            errorText: 'Interrupted before the tool call completed.',
            toolMetadata: { interrupted: true },
          },
        ],
      },
    ];

    rerender(<Chat {...props} />);

    expect(container.querySelector('[data-waiting-tool-call]')).toBeNull();
    expect(container.querySelector('.fb-message-list')?.textContent).toContain('Stopped');
    expect(composerInput().getAttribute('aria-placeholder')).not.toBe(
      'Answer above, or add a follow-up',
    );
  });

  it('denies with a reason through the AI SDK', async () => {
    state.messages = [message, approvalMessage({})];

    render(<Chat agent="support" />);

    fireEvent.click(screen.getByRole('button', { name: 'Deny' }));

    fireEvent.change(screen.getByLabelText('Reason for denying'), {
      target: { value: 'Not today' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Deny' }));

    await waitFor(() =>
      expect(state.addToolApprovalResponse).toHaveBeenCalledWith({
        id: 'approval-1',
        approved: false,
        reason: 'Not today',
      }),
    );
  });

  it('denies without a reason through settle and applies the returned part', async () => {
    state.messages = [message, approvalMessage({})];

    state.fetch.mockResolvedValue(
      Response.json({
        status: 'denied',
        settlement: {
          status: 'settled',
          allSettled: true,
          part: { ...approvalMessage({}).parts[1], state: 'output-denied' },
        },
      }),
    );

    render(<Chat agent="support" defaultChatId="chat-1" />);

    fireEvent.click(screen.getByRole('button', { name: 'Deny' }));
    fireEvent.click(screen.getByRole('button', { name: 'Deny' }));

    await waitFor(() => expect(state.setMessages).toHaveBeenCalled());

    const [url, init] = state.fetch.mock.calls.at(-1)!;

    expect(String(url)).toContain('/agents/support/chats/chat-1/settle');
    expect(JSON.parse(init.body as string)).toEqual({ toolCallId: 'call-1', approved: false });
    expect(state.addToolApprovalResponse).not.toHaveBeenCalled();
  });

  it('shows no Auto-approve control, even for an agent with approval tools', async () => {
    const user = userEvent.setup();

    state.agents = [{ ...supportAgent, approval: true }];

    render(<Chat agent="support" />);

    expect(screen.queryByRole('switch', { name: 'Auto-approve' })).toBeNull();
    expect(screen.queryByText('Auto-approve')).toBeNull();

    await user.click(screen.getByRole('button', { name: /^Add files/ }));

    expect(screen.queryByText('Auto-approve')).toBeNull();
  });

  it('puts composerMenuItems in the + menu', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();

    render(
      <Chat
        agent="support"
        composerMenuItems={<ComposerMenuItem onSelect={onSelect}>Export chat</ComposerMenuItem>}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Add files and more' }));
    await user.click(screen.getByRole('menuitem', { name: 'Export chat' }));

    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('sends no autoApprove with a new chat', async () => {
    state.agents = [{ ...supportAgent, approval: true }];

    render(<Chat agent="support" />);

    expect(await sendTransportMessage()).toEqual({
      clientNonce: expect.any(String),
      messages: [message],
    });
  });

  it('titles a tool card with the label from the manifest, else its slug', () => {
    state.messages = [message, approvalMessage({})];

    const title = () => document.querySelector('.fb-tool-card__title')?.textContent;
    const { unmount } = render(<Chat agent="support" />);

    expect(title()).toBe('close_ticket');

    unmount();
    state.agents = [{ ...supportAgent, toolLabels: { close_ticket: 'Close ticket' } }];

    render(<Chat agent="support" />);

    expect(title()).toBe('Close ticket');
  });
});

describe('Chat composer parts', () => {
  const pricing = { source: 'pages', id: 'pricing', label: 'Pricing page' };
  const mention = { ...pricing, start: 4, end: 17 };

  const mentioned: UIMessage = {
    id: 'user-mention',
    role: 'user',
    parts: [
      { type: 'text', text: 'Ask @Pricing page' },
      { type: 'data-mention', data: mention },
    ],
  };

  beforeEach(() => {
    state.status = 'ready';
    state.error = undefined;
    state.messages = [];
    state.commands = [];
    state.sendMessage.mockReset();
    state.history = { messages: [], queued: [], loadedChatId: undefined, loading: false };
    state.agents = [];
    state.toolRenderers = [];
    setAdapter();
  });

  it('sends attachments, then the text, then one data-mention part per chip', async () => {
    render(<Chat agent="support" />);

    paste({ getData: () => 'p'.repeat(651) });
    type('Ask ');
    insertMention(pricing);
    press('Enter');

    await waitFor(() => expect(state.sendMessage).toHaveBeenCalledOnce());

    expect(state.sendMessage.mock.calls[0][0].parts).toEqual([
      { type: 'data-paste', data: { text: 'p'.repeat(651), filename: expect.any(String) } },
      { type: 'text', text: 'Ask @Pricing page' },
      { type: 'data-mention', data: mention },
    ]);
  });

  it('restores the prompt when metadata fails before the message is sent', async () => {
    const onError = vi.fn();

    state.buildMetadata.mockImplementationOnce(() => {
      throw new Error('No page');
    });

    render(<Chat agent="support" onError={onError} />);

    paste({ getData: () => 'p'.repeat(651) });
    type('Hello');
    press('Enter');

    await waitFor(() => expect(onError).toHaveBeenCalledOnce());

    expect(onError.mock.calls[0][0].message).toBe('No page');
    expect(screen.getByRole('alert').textContent).not.toContain('Command failed');
    expect(state.sendMessage).not.toHaveBeenCalled();

    await waitFor(() => expect(composerText()).toBe('Hello'));

    expect(screen.getByRole('group', { name: 'Pasted text, PASTED, ready' })).toBeTruthy();
  });

  it('does not restore the prompt when sendMessage rejects after taking it', async () => {
    const onError = vi.fn();

    state.sendMessage.mockRejectedValueOnce(new Error('Panel closed'));

    render(<Chat agent="support" onError={onError} />);

    paste({ getData: () => 'p'.repeat(651) });
    type('Hello');
    press('Enter');

    await waitFor(() => expect(onError).toHaveBeenCalledOnce());

    expect(onError.mock.calls[0][0].message).toBe('Panel closed');
    expect(state.sendMessage).toHaveBeenCalledOnce();

    await waitFor(() => expect(composerText()).toBe(''));

    expect(screen.queryByTestId('attachment-card')).toBeNull();
  });

  it('shows the @label and hides the data-mention part', () => {
    state.messages = [mentioned];

    const { container } = render(<Chat agent="support" />);

    expect(screen.getByText('Ask @Pricing page')).toBeTruthy();
    expect(container.querySelector('[data-part="unknown"]')).toBeNull();
    expect(container.querySelector('.fb-data-part')).toBeNull();
  });

  it('shows "Command failed" when a command rejects', async () => {
    const onError = vi.fn();

    state.commands = [
      {
        id: 'model',
        title: 'Pick a model',
        arguments: true,
        execute: () => Promise.reject(new Error('No such model')),
      },
    ];

    render(<Chat agent="support" onError={onError} />);

    type('/model nope');
    press('Enter');

    await waitFor(() => expect(onError).toHaveBeenCalledOnce());

    expect(onError.mock.calls[0][0].message).toBe('Command failed: No such model');
    expect(screen.getByRole('alert').textContent).toContain('Command failed: No such model');
    expect(state.sendMessage).not.toHaveBeenCalled();
  });

  it('keeps the chip when a sent message is edited', async () => {
    state.messages = [mentioned];

    render(<Chat agent="support" />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    const input = screen.getByRole('textbox', { name: 'Edit message' });

    expect(input.querySelector('.fb-composer-mention')?.textContent).toBe('@Pricing page');

    type(' now', input);
    fireEvent.click(within(input.closest('form')!).getByRole('button', { name: 'Send' }));

    await waitFor(() => expect(state.sendMessage).toHaveBeenCalledOnce());

    expect(state.sendMessage.mock.calls[0][0]).toMatchObject({
      messageId: 'user-mention',
      parts: [
        { type: 'text', text: 'Ask @Pricing page now' },
        { type: 'data-mention', data: mention },
      ],
    });
  });
});

describe('Chat onBeforeSubmit', () => {
  beforeEach(() => {
    state.status = 'ready';
    state.error = undefined;
    state.messages = [];
    state.sendMessage.mockReset();
    state.history = { messages: [], queued: [], loadedChatId: undefined, loading: false };
    state.agents = [];
    state.toolRenderers = [];
    setAdapter();
  });

  function send(text: string) {
    paste({ getData: () => 'p'.repeat(651) });
    type(text);
    press('Enter');
  }

  it.each([
    ['synchronously', () => true],
    ['asynchronously', () => Promise.resolve(true)],
  ])(
    'sends nothing, clears the text and keeps attachments when handled %s',
    async (_name, handle) => {
      const onBeforeSubmit = vi.fn(handle);

      render(<Chat agent="support" onBeforeSubmit={onBeforeSubmit} />);

      send('/model sonnet');

      await waitFor(() =>
        expect(onBeforeSubmit).toHaveBeenCalledWith({
          text: '/model sonnet',
          mentions: [],
          attachments: [
            { type: 'paste', text: 'p'.repeat(651), filename: expect.any(String) as string },
          ],
        }),
      );

      await waitFor(() => expect(composerText()).toBe(''));

      expect(state.sendMessage).not.toHaveBeenCalled();
      expect(screen.getAllByRole('listitem')).toHaveLength(1);
    },
  );

  it('sends the message when not handled', async () => {
    render(<Chat agent="support" onBeforeSubmit={() => false} />);

    send('Hello');

    await waitFor(() => expect(state.sendMessage).toHaveBeenCalledOnce());

    expect(state.sendMessage.mock.calls[0][0].parts.at(-1)).toEqual({
      type: 'text',
      text: 'Hello',
    });

    await waitFor(() => expect(screen.queryAllByRole('listitem')).toHaveLength(0));
  });

  it('sends nothing and reports the error when the hook rejects', async () => {
    const onError = vi.fn();

    render(
      <Chat
        agent="support"
        onError={onError}
        onBeforeSubmit={() => Promise.reject(new Error('Unknown command'))}
      />,
    );

    send('/nope');

    await waitFor(() => expect(onError).toHaveBeenCalledOnce());

    expect(onError.mock.calls[0][0].message).toBe('Command failed: Unknown command');
    expect(screen.getByRole('alert').textContent).toContain('Command failed: Unknown command');
    expect(state.sendMessage).not.toHaveBeenCalled();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });
});

function turnRequestError(code: string) {
  return new APICallError({
    message: 'Request failed',
    url: '/api/agents/support',
    requestBodyValues: undefined,
    statusCode: 409,
    responseBody: JSON.stringify({
      detail: 'The selected model is unavailable.',
      code,
      errors: [],
    }),
  });
}

describe('Chat queue', () => {
  beforeEach(() => {
    state.status = 'streaming';
    state.error = undefined;
    state.messages = [];
    state.commands = [];
    state.dataRenderers = [];
    state.sendMessage.mockReset();
    state.stop.mockReset();
    state.history = { messages: [], queued: [], loadedChatId: undefined, loading: false };
    state.agents = [];
    state.toolRenderers = [];
    setAdapter();
  });

  function rows() {
    return [...document.querySelectorAll('[aria-label="Queued messages"] li')].map(
      (row) =>
        `${row.querySelector('.fb-chat__queued-label')?.textContent} ${row.querySelector('.fb-chat__queued-text')?.textContent}`,
    );
  }

  function row(text: string) {
    const match = [
      ...document.querySelectorAll<HTMLElement>('[aria-label="Queued messages"] li'),
    ].find((candidate) => candidate.querySelector('.fb-chat__queued-text')?.textContent === text);

    if (!match) throw new Error(`No queued row ${text}`);

    return within(match);
  }

  async function queue(text: string) {
    type(text);
    press('Enter');

    await waitFor(() => expect(composerText()).toBe(''));
  }

  const sentText = (call: number) =>
    (state.sendMessage.mock.calls[call]?.[0] as { parts: UIMessage['parts'] }).parts.at(-1);

  it('queues sends mid-turn and runs them one at a time after a normal end', async () => {
    const first = Promise.withResolvers<void>();
    const { rerender } = render(<Chat {...props} />);

    await queue('One');
    await queue('Two');
    await queue('Three');

    expect(rows()).toEqual(['Queued One', 'Queued Two', 'Queued Three']);
    expect(state.sendMessage).not.toHaveBeenCalled();

    state.sendMessage.mockReturnValueOnce(first.promise);
    state.status = 'ready';
    rerender(<Chat {...props} />);

    await waitFor(() => expect(state.sendMessage).toHaveBeenCalledOnce());

    expect(sentText(0)).toEqual({ type: 'text', text: 'One' });
    expect(state.sendMessage.mock.calls[0]?.[0]).toMatchObject({ metadata: { source: 'ui' } });
    expect(rows()).toEqual(['Queued Two', 'Queued Three']);

    await act(() => {
      first.resolve();

      return first.promise;
    });

    await waitFor(() => expect(state.sendMessage).toHaveBeenCalledTimes(3));

    expect(sentText(1)).toEqual({ type: 'text', text: 'Two' });
    expect(sentText(2)).toEqual({ type: 'text', text: 'Three' });
    expect(rows()).toEqual([]);
  });

  it('pauses on Stop, sends a new prompt first, and runs a paused one on Send now', async () => {
    const { rerender } = render(<Chat {...props} />);

    await queue('Later');

    expect(row('Later').queryByRole('button', { name: 'Send now' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));

    expect(state.stop).toHaveBeenCalledOnce();
    expect(rows()).toEqual(['Paused Later']);

    state.status = 'ready';
    rerender(<Chat {...props} />);

    await act(() => Promise.resolve());

    expect(state.sendMessage).not.toHaveBeenCalled();

    type('Fresh');
    press('Enter');

    await waitFor(() => expect(state.sendMessage).toHaveBeenCalledOnce());

    expect(sentText(0)).toEqual({ type: 'text', text: 'Fresh' });
    expect(rows()).toEqual(['Paused Later']);

    fireEvent.click(row('Later').getByRole('button', { name: 'Send now' }));

    await waitFor(() => expect(state.sendMessage).toHaveBeenCalledTimes(2));

    expect(sentText(1)).toEqual({ type: 'text', text: 'Later' });
    expect(rows()).toEqual([]);
  });

  it('pauses when the turn fails', async () => {
    const { rerender } = render(<Chat {...props} />);

    await queue('Later');

    act(() => state.options?.onError?.(new Error('Stream failed')));
    state.status = 'error';
    rerender(<Chat {...props} />);

    await act(() => Promise.resolve());

    expect(rows()).toEqual(['Paused Later']);
    expect(state.sendMessage).not.toHaveBeenCalled();

    fireEvent.click(row('Later').getByRole('button', { name: 'Send now' }));

    await waitFor(() => expect(state.sendMessage).toHaveBeenCalledOnce());
  });

  it('queues sends while a question waits, without Send now, then runs them in order', async () => {
    state.status = 'ready';
    state.toolRenderers = [{ kind: 'question', render: Question }];
    state.messages = [message, questionMessage('input-available')];

    const { container, rerender } = render(<Chat {...props} />);

    await queue('One');
    await queue('Two');
    await act(() => Promise.resolve());

    expect(composer(container)?.hidden).toBe(false);
    expect(rows()).toEqual(['Queued One', 'Queued Two']);
    expect(screen.queryByRole('button', { name: 'Send now' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    expect(screen.getByTestId('question-input-available')).toBeTruthy();
    expect(state.sendMessage).not.toHaveBeenCalled();
    expect(state.addToolOutput).not.toHaveBeenCalled();

    const first = Promise.withResolvers<void>();

    state.sendMessage.mockReturnValueOnce(first.promise);
    state.messages = [message, questionMessage('output-available')];
    rerender(<Chat {...props} />);

    await waitFor(() => expect(state.sendMessage).toHaveBeenCalledOnce());

    expect(sentText(0)).toEqual({ type: 'text', text: 'One' });

    first.resolve();

    await waitFor(() => expect(state.sendMessage).toHaveBeenCalledTimes(2));

    expect(sentText(1)).toEqual({ type: 'text', text: 'Two' });
  });

  it('removes an entry, and edits one back into an empty composer only', async () => {
    const { rerender } = render(<Chat {...props} />);

    await queue('One');
    await queue('Two');

    fireEvent.click(row('One').getByRole('button', { name: 'Remove' }));

    expect(rows()).toEqual(['Queued Two']);

    type('Draft');

    await waitFor(() =>
      expect(row('Two').getByRole<HTMLButtonElement>('button', { name: 'Edit' }).disabled).toBe(
        true,
      ),
    );

    press('Enter');

    await waitFor(() => expect(composerText()).toBe(''));

    await waitFor(() =>
      expect(row('Two').getByRole<HTMLButtonElement>('button', { name: 'Edit' }).disabled).toBe(
        false,
      ),
    );

    fireEvent.click(row('Two').getByRole('button', { name: 'Edit' }));

    await waitFor(() => expect(composerText()).toBe('Two'));

    expect(rows()).toEqual(['Queued Draft']);

    state.status = 'ready';
    rerender(<Chat {...props} />);

    await waitFor(() => expect(state.sendMessage).toHaveBeenCalledOnce());

    expect(sentText(0)).toEqual({ type: 'text', text: 'Draft' });
  });

  it('keeps a chat’s entries, paused, across a chat switch', async () => {
    render(<Chat {...props} defaultChatId="one" />);

    await queue('Later');

    fireEvent.click(screen.getByText('Untitled'));

    expect(rows()).toEqual([]);

    fireEvent.click(screen.getByText('One'));

    expect(rows()).toEqual(['Paused Later']);
  });

  it('queues a queue command as its / text, and pauses when it rejects', async () => {
    const review = vi.fn(() => Promise.reject(new Error('No reviewer')));

    state.commands = [
      { id: 'review', title: 'Review', arguments: true, queue: true, execute: review },
      { id: 'plan', title: 'Plan', arguments: true, execute: vi.fn() },
    ];

    const { rerender } = render(<Chat {...props} />);

    await queue('/review the footer');
    await queue('/plan on');
    await queue('After');

    expect(rows()).toEqual(['Queued /review the footer', 'Queued After']);
    expect(state.commands[1]?.execute).toHaveBeenCalledWith('on');

    state.status = 'ready';
    rerender(<Chat {...props} />);

    await waitFor(() => expect(review).toHaveBeenCalledWith('the footer'));
    await waitFor(() => expect(rows()).toEqual(['Paused After']));

    expect(screen.getByRole('alert').textContent).toContain('Command failed: No reviewer');
    expect(state.sendMessage).not.toHaveBeenCalled();
  });

  it('offers Steer only when the adapter can steer', async () => {
    setAdapter(undefined, ['steerMessage']);
    render(<Chat {...props} defaultChatId="one" />);

    await queue('Later');

    expect(row('Later').queryByRole('button', { name: 'Steer' })).toBeNull();
    expect(row('Later').getByRole('button', { name: 'Edit' })).toBeTruthy();
  });

  it('steers an entry into the turn and drops it when the reply takes it', async () => {
    const steerMessage = vi.fn((_chatId: unknown, _message: UIMessage) => Promise.resolve());

    state.adapter = { ...state.adapter, steerMessage };

    render(<Chat {...props} defaultChatId="one" />);

    await queue('Skip the footer');
    await queue('Then this');

    fireEvent.click(row('Skip the footer').getByRole('button', { name: 'Steer' }));

    await waitFor(() => expect(steerMessage).toHaveBeenCalledOnce());

    const [chatId, steered] = steerMessage.mock.calls[0] ?? [];

    expect(chatId).toBe('one');
    expect(steered).toEqual({
      id: expect.any(String),
      role: 'user',
      parts: [{ type: 'text', text: 'Skip the footer' }],
      metadata: { source: 'ui' },
    });
    expect(rows()).toEqual(['Steering Skip the footer', 'Queued Then this']);
    expect(row('Skip the footer').queryByRole('button', { name: 'Remove' })).toBeNull();

    act(() =>
      state.options?.onData?.({
        type: 'data-steered',
        id: steered?.id,
        data: { messageId: steered?.id, text: 'Skip the footer' },
      }),
    );

    expect(rows()).toEqual(['Queued Then this']);
  });

  it('leaves a steer the turn did not reach to the backend', async () => {
    const steerMessage = vi.fn(() => Promise.resolve());

    state.adapter = { ...state.adapter, steerMessage };

    const { rerender } = render(<Chat {...props} defaultChatId="one" />);

    await queue('Skip the footer');

    fireEvent.click(row('Skip the footer').getByRole('button', { name: 'Steer' }));

    await waitFor(() => expect(steerMessage).toHaveBeenCalledOnce());

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));

    act(() =>
      state.options?.onFinish?.({
        message,
        messages: [message],
        isAbort: true,
        isDisconnect: false,
        isError: false,
      }),
    );

    state.status = 'ready';
    rerender(<Chat {...props} defaultChatId="one" />);

    await act(() => Promise.resolve());

    expect(rows()).toEqual([]);
    expect(state.sendMessage).not.toHaveBeenCalled();
  });

  it.each([
    ['before', ['accept', 'finish']],
    ['after', ['finish', 'accept']],
  ] as const)(
    'reconciles a steer acknowledged %s the turn closes without sending it again',
    async (_timing, order) => {
      const accepted = Promise.withResolvers<void>();
      const loadMessages = vi.fn(() => Promise.resolve({ messages: [message], queued: [] }));

      state.adapter = {
        ...state.adapter,
        steerMessage: () => accepted.promise,
        loadMessages,
        loadTurnState: () => Promise.resolve('idle'),
      };

      render(<Chat {...props} defaultChatId="one" />);

      await queue('Skip the footer');
      fireEvent.click(row('Skip the footer').getByRole('button', { name: 'Steer' }));
      const actions = {
        accept: () => accepted.resolve(),
        finish: () =>
          state.options?.onFinish?.({
            message,
            messages: [message],
            isAbort: false,
            isDisconnect: false,
            isError: false,
          }),
      };

      for (const action of order) {
        await act(() => Promise.resolve(actions[action]()));
      }

      await waitFor(() => expect(loadMessages).toHaveBeenCalledOnce());

      expect(rows()).toEqual([]);
      expect(state.sendMessage).not.toHaveBeenCalled();
    },
  );

  it('shows a steered message once the first turn of a new chat closes', async () => {
    const created = captureChatId();
    const loadMessages = vi.fn(() => Promise.resolve({ messages: [message], queued: [] }));

    state.adapter = {
      ...state.adapter,
      steerMessage: () => Promise.resolve(),
      loadMessages,
      loadTurnState: () => Promise.resolve('idle'),
    };

    render(<Chat {...props} />);
    act(() => created.report?.('new-chat'));

    await queue('Skip the footer');
    fireEvent.click(row('Skip the footer').getByRole('button', { name: 'Steer' }));
    await act(() => Promise.resolve());

    act(() =>
      state.options?.onFinish?.({
        message,
        messages: [message],
        isAbort: false,
        isDisconnect: false,
        isError: false,
      }),
    );

    await waitFor(() => expect(state.setMessages).toHaveBeenCalledWith([message]));

    expect(loadMessages).toHaveBeenCalledWith('new-chat');
    expect(rows()).toEqual([]);
  });

  it('keeps a rejected steer when the running turn closes first', async () => {
    const accepted = Promise.withResolvers<void>();
    state.adapter = { ...state.adapter, steerMessage: () => accepted.promise };
    render(<Chat {...props} defaultChatId="one" />);

    await queue('Skip the footer');
    fireEvent.click(row('Skip the footer').getByRole('button', { name: 'Steer' }));

    act(() =>
      state.options?.onFinish?.({
        message,
        messages: [message],
        isAbort: false,
        isDisconnect: false,
        isError: false,
      }),
    );

    await act(() => Promise.resolve(accepted.reject(new Error('Try again'))));

    expect(rows()).toEqual(['Paused Skip the footer']);
    expect(state.sendMessage).not.toHaveBeenCalled();
  });

  it('reports a failed steer and keeps the entry queued', async () => {
    const onError = vi.fn();

    state.adapter = {
      ...state.adapter,
      steerMessage: () => Promise.reject(new Error('Panel closed')),
    };

    render(<Chat {...props} defaultChatId="one" onError={onError} />);

    await queue('Skip the footer');

    fireEvent.click(row('Skip the footer').getByRole('button', { name: 'Steer' }));

    await waitFor(() => expect(onError).toHaveBeenCalledOnce());

    expect(onError.mock.calls[0]?.[0].message).toBe('Panel closed');
    expect(rows()).toEqual(['Queued Skip the footer']);
  });

  it('renders a steered message inside the reply, where the reply took it', () => {
    state.status = 'ready';
    state.dataRenderers = [{ kind: 'steered', render: SteeredPart }];

    state.messages = [
      message,
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [
          { type: 'text', text: 'Reading the page' },
          { type: 'data-steered', id: 's1', data: { messageId: 's1', text: 'Skip the footer' } },
          { type: 'data-steered', id: 's2', data: { messageId: 's2' } },
          { type: 'text', text: 'Done' },
        ],
      },
    ];

    const { container } = render(<Chat {...props} />);

    const reply = container.querySelectorAll('.fb-message')[1] as HTMLElement;
    const steered = reply.querySelector('[data-part="steered"]') as HTMLElement;

    expect(steered.textContent).toBe('Skip the footer');
    expect(screen.getByText('Reading the page').compareDocumentPosition(steered)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(steered.compareDocumentPosition(screen.getByText('Done'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(reply.querySelector('.fb-data-part')?.textContent).toContain('"messageId": "s2"');
  });

  function captureChatId() {
    const created: { report?: (chatId: string) => void } = {};
    const { createTransport } = state.adapter;

    state.adapter = {
      ...state.adapter,
      createTransport: (options) => {
        created.report = options.onChatId;

        return createTransport(options);
      },
    };

    return created;
  }

  const finish = (end: { isAbort?: boolean; isError?: boolean } = {}) =>
    act(() =>
      state.options?.onFinish?.({
        message,
        messages: [message],
        isAbort: end.isAbort ?? false,
        isDisconnect: false,
        isError: end.isError ?? false,
      }),
    );

  it('runs an entry queued in a new chat once the first reply creates the chat', async () => {
    const created = captureChatId();
    const { rerender } = render(<Chat {...props} />);

    await queue('Later');

    act(() => created.report?.('c9'));
    finish();
    state.status = 'ready';
    rerender(<Chat {...props} />);

    await waitFor(() => expect(state.sendMessage).toHaveBeenCalledOnce());

    expect(sentText(0)).toEqual({ type: 'text', text: 'Later' });
    expect(rows()).toEqual([]);
  });

  it('runs an entry queued in a new controlled chat once the host takes the new id', async () => {
    const created = captureChatId();
    const onChatIdChange = vi.fn();
    const { rerender } = render(
      <Chat {...props} chatId={undefined} onChatIdChange={onChatIdChange} />,
    );

    await queue('Later');

    act(() => created.report?.('c9'));
    finish();

    expect(onChatIdChange).toHaveBeenCalledWith('c9');

    state.status = 'ready';
    rerender(<Chat {...props} chatId="c9" onChatIdChange={onChatIdChange} />);

    await waitFor(() => expect(state.sendMessage).toHaveBeenCalledOnce());

    expect(sentText(0)).toEqual({ type: 'text', text: 'Later' });
  });

  it('drops a new chat’s entries when the user leaves it before it exists', async () => {
    render(<Chat {...props} />);

    await queue('Later');

    fireEvent.click(screen.getByText('One'));

    expect(rows()).toEqual([]);
    expect(state.sendMessage).not.toHaveBeenCalled();
  });

  it('runs nothing after Stop even when the turn ends normally after it', async () => {
    const { rerender } = render(<Chat {...props} defaultChatId="one" />);

    await queue('Later');

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    finish();
    state.status = 'ready';
    rerender(<Chat {...props} defaultChatId="one" />);

    await act(() => Promise.resolve());

    expect(state.sendMessage).not.toHaveBeenCalled();
    expect(rows()).toEqual(['Paused Later']);
  });

  it('keeps Edit off while the composer holds only a mention', async () => {
    render(<Chat {...props} defaultChatId="one" />);

    await queue('Later');

    insertMention({ id: 'doc-1', label: 'Pricing', source: 'docs' });

    await waitFor(() =>
      expect(row('Later').getByRole<HTMLButtonElement>('button', { name: 'Edit' }).disabled).toBe(
        true,
      ),
    );
  });

  it('holds the queue while a client tool’s output sends the next step', async () => {
    state.executeClientTool.mockResolvedValue({ ok: true });

    const { rerender } = render(<Chat {...props} defaultChatId="one" />);

    await queue('Later');

    await act(async () => {
      await state.options?.onToolCall?.({
        toolCall: { dynamic: true, toolName: 'page', toolCallId: 't1', input: {} },
      });
    });

    state.status = 'ready';
    rerender(<Chat {...props} defaultChatId="one" />);

    await act(() => Promise.resolve());

    expect(state.addToolOutput).toHaveBeenCalledOnce();
    expect(state.sendMessage).not.toHaveBeenCalled();
    expect(rows()).toEqual(['Queued Later']);
  });

  it('runs entries in order after Send now on a later one', async () => {
    const first = Promise.withResolvers<void>();
    const { rerender } = render(<Chat {...props} defaultChatId="one" />);

    await queue('One');
    await queue('Two');

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    state.status = 'ready';
    rerender(<Chat {...props} defaultChatId="one" />);

    state.sendMessage.mockReturnValueOnce(first.promise);
    fireEvent.click(row('Two').getByRole('button', { name: 'Send now' }));

    await waitFor(() => expect(state.sendMessage).toHaveBeenCalledOnce());

    expect(sentText(0)).toEqual({ type: 'text', text: 'Two' });
    expect(rows()).toEqual(['Queued One']);

    await act(() => {
      first.resolve();

      return first.promise;
    });

    await waitFor(() => expect(state.sendMessage).toHaveBeenCalledTimes(2));

    expect(sentText(1)).toEqual({ type: 'text', text: 'One' });
  });

  it('runs an entry queued while a stopped turn winds down, and keeps the earlier one paused', async () => {
    const { rerender } = render(<Chat {...props} defaultChatId="one" />);

    await queue('Later');

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));

    await queue('Fresh');

    finish({ isAbort: true });

    expect(rows()).toEqual(['Paused Later', 'Queued Fresh']);

    state.status = 'ready';
    rerender(<Chat {...props} defaultChatId="one" />);

    await waitFor(() => expect(state.sendMessage).toHaveBeenCalledOnce());

    expect(sentText(0)).toEqual({ type: 'text', text: 'Fresh' });
    expect(rows()).toEqual(['Paused Later']);
  });

  it('pauses every entry when a turn aborts without Stop', async () => {
    render(<Chat {...props} defaultChatId="one" />);

    await queue('Later');

    finish({ isAbort: true });

    expect(rows()).toEqual(['Paused Later']);
  });

  it('puts a message back, paused, when building its metadata fails', async () => {
    const { rerender } = render(<Chat {...props} defaultChatId="one" />);

    await queue('One');
    await queue('Two');

    state.buildMetadata.mockImplementationOnce(() => {
      throw new Error('No page');
    });

    state.status = 'ready';
    rerender(<Chat {...props} defaultChatId="one" />);

    await waitFor(() => expect(rows()).toEqual(['Paused One', 'Paused Two']));

    expect(state.sendMessage).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('No page');
  });
});

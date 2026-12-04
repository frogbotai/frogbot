import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ChatInit, UIMessage } from 'ai';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  messages: [] as UIMessage[],
  options: undefined as ChatInit<UIMessage> | undefined,
  saveDetail: vi.fn(() => Promise.resolve()),
  manifestDetail: undefined as 'verbose' | 'normal' | 'focus' | undefined,
  agentDetail: undefined as 'verbose' | 'normal' | 'focus' | undefined,
  ownRowTools: undefined as string[] | undefined,
  adapter: undefined as unknown,
  history: { messages: [] as UIMessage[], queued: [] as UIMessage[], summaries: {} },
}));

vi.mock('@ai-sdk/react', () => ({
  useChat: (options: ChatInit<UIMessage>) => {
    state.options = options;

    return {
      status: 'ready',
      messages: state.messages,
      sendMessage: vi.fn(),
      stop: vi.fn(),
      setMessages: vi.fn(),
      addToolOutput: vi.fn(),
      addToolApprovalResponse: vi.fn(),
      clearError: vi.fn(),
    };
  },
}));

vi.mock('../../../../packages/ui/src/chat/provider', () => ({
  useChatProvider: () => ({
    adapter: (state.adapter ??= {
      createTransport: () => ({}),
      loadMessages: vi.fn(),
      saveDetail: state.saveDetail,
    }),
    loading: false,
    manifest: {
      defaultAgent: 'support',
      transcribe: false,
      ...(state.manifestDetail ? { detail: state.manifestDetail } : {}),
      agents: [
        {
          slug: 'support',
          label: 'Support',
          source: 'config',
          defaultModel: 'openai/gpt-4o',
          models: ['openai/gpt-4o'],
          toolLabels: { read_page: 'Read page' },
          ...(state.agentDetail ? { detail: state.agentDetail } : {}),
          ...(state.ownRowTools ? { ownRowTools: state.ownRowTools } : {}),
        },
      ],
    },
    toolRenderers: [],
    dataRenderers: [],
    commands: [],
  }),
}));

vi.mock('../../../../packages/ui/src/chat/use-chat', () => ({
  useChatMessages: () => ({ ...state.history, loadedChatId: undefined, loading: false }),
}));

vi.mock('../../../../packages/ui/src/chat/use-chats', () => ({
  emitChatMutation: vi.fn(),
  useChatDocument: () => ({ refresh: vi.fn() }),
  useChats: () => ({ docs: [], loading: false, refresh: vi.fn() }),
}));

import { Chat } from '../../../../packages/ui/src/chat/chat';

const reply: UIMessage = {
  id: 'reply-1',
  role: 'assistant',
  parts: [
    {
      type: 'tool-read_page',
      toolCallId: 'a',
      state: 'output-available',
      input: { url: 'a' },
      output: '',
    },
    {
      type: 'tool-read_page',
      toolCallId: 'b',
      state: 'output-available',
      input: { url: 'b' },
      output: '',
    },
    { type: 'text', text: 'Here is what I found.', state: 'done' },
  ],
};

const detail = () => screen.getByRole('button', { name: /^Detail: / });

describe('Chat detail level', () => {
  beforeEach(() => {
    state.messages = [reply];
    state.saveDetail.mockClear();
    state.manifestDetail = undefined;
    state.agentDetail = undefined;
    state.ownRowTools = undefined;
    state.adapter = undefined;
    state.history = { messages: [], queued: [], summaries: {} };
  });

  it('folds runs at normal by default, labelled from the agent’s tool labels', () => {
    render(<Chat agent="support" />);

    expect(detail().textContent).toContain('Normal');
    expect(screen.getByRole('button', { name: 'Used Read page ×2' })).toBeTruthy();
  });

  it('starts at the agent’s default, and the person’s saved pick wins over it', () => {
    state.agentDetail = 'verbose';

    const { unmount } = render(<Chat agent="support" />);

    expect(detail().textContent).toContain('Verbose');
    expect(document.querySelectorAll('[data-part="tool"]')).toHaveLength(2);

    unmount();

    state.manifestDetail = 'focus';
    render(<Chat agent="support" />);

    expect(detail().textContent).toContain('Focus');
    expect(document.querySelectorAll('[data-part="run"]:not([hidden])')).toHaveLength(0);
  });

  it('saves a new pick through the adapter and applies it at once', async () => {
    const user = userEvent.setup();

    render(<Chat agent="support" />);
    await user.click(detail());
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Verbose/ }));

    expect(state.saveDetail).toHaveBeenCalledWith('verbose');
    expect(document.querySelectorAll('[data-part="tool"]')).toHaveLength(2);
  });

  it('words a line with summaries from loaded messages, then from the stream', () => {
    state.history = { messages: [], queued: [], summaries: { 'a+2': 'Read 2 pages' } };

    render(<Chat agent="support" initialSummaries={{ 'a+2': 'Old wording' }} />);

    expect(screen.getByRole('button', { name: 'Read 2 pages' })).toBeTruthy();

    act(() => {
      state.options?.onData?.({
        type: 'data-summary',
        data: { key: 'a+2', text: 'Read the docs twice' },
      } as never);
    });

    expect(screen.getByRole('button', { name: 'Read the docs twice' })).toBeTruthy();
  });

  it('keeps a tool the manifest lists in ownRowTools out of the line', () => {
    state.ownRowTools = ['read_page'];

    render(<Chat agent="support" />);

    expect(document.querySelectorAll('[data-part="run"]')).toHaveLength(0);
    expect(document.querySelectorAll('[data-part="tool"]')).toHaveLength(2);
  });

  it('keeps a new pick when the chat remounts with the same adapter', async () => {
    const user = userEvent.setup();
    const first = render(<Chat agent="support" />);

    await user.click(detail());
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Focus/ }));
    first.unmount();

    render(<Chat agent="support" />);

    expect(detail().textContent).toContain('Focus');
  });
});

import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ChatInit, UIMessage } from 'ai';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  messages: [] as UIMessage[],
  options: undefined as ChatInit<UIMessage> | undefined,
  status: 'ready' as 'ready' | 'streaming',
  providerDetail: undefined as 'verbose' | 'normal' | 'focus' | undefined,
  agentDetail: undefined as 'verbose' | 'normal' | 'focus' | undefined,
  ownRowTools: undefined as string[] | undefined,
  adapter: undefined as unknown,
  history: { messages: [] as UIMessage[], queued: [] as UIMessage[], summaries: {} },
}));

vi.mock('@ai-sdk/react', () => ({
  useChat: (options: ChatInit<UIMessage>) => {
    state.options = options;

    return {
      status: state.status,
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
    }),
    ...(state.providerDetail ? { detail: state.providerDetail } : {}),
    loading: false,
    manifest: {
      defaultAgent: 'support',
      transcribe: false,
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

vi.mock('../../../../packages/ui/src/chat/use-chat-messages', () => ({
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

const tools = () => document.querySelectorAll('[data-part="tool"]:not([hidden] *)');
const lines = () => document.querySelectorAll('[data-part="run"]:not([hidden])');

describe('Chat detail level', () => {
  beforeEach(() => {
    state.messages = [reply];
    state.status = 'ready';
    state.providerDetail = undefined;
    state.agentDetail = undefined;
    state.ownRowTools = undefined;
    state.adapter = undefined;
    state.history = { messages: [], queued: [], summaries: {} };
  });

  it('folds runs at normal by default, labelled from the agent’s tool labels', () => {
    render(<Chat agent="support" />);

    expect(screen.getByRole('button', { name: 'Used read page ×2' })).toBeTruthy();
    expect(tools()).toHaveLength(0);
  });

  it('puts no detail control in the composer', () => {
    render(<Chat agent="support" />);

    expect(screen.queryByRole('button', { name: /detail/i })).toBeNull();
    expect(
      document.querySelector('.fb-composer .fb-composer-select[aria-label^="Detail"]'),
    ).toBeNull();
  });

  it('takes the Chat prop over the provider prop, and the provider prop over the agent’s default', () => {
    state.agentDetail = 'verbose';

    const first = render(<Chat agent="support" />);

    expect(tools()).toHaveLength(2);
    expect(lines()).toHaveLength(0);

    first.unmount();

    state.providerDetail = 'normal';

    const second = render(<Chat agent="support" />);

    expect(lines()).toHaveLength(1);

    second.unmount();

    render(<Chat agent="support" detail="focus" />);

    expect(lines()).toHaveLength(0);
    expect(screen.getByText('Here is what I found.')).toBeTruthy();
  });

  it('applies a new detail prop at once, keeping the folded cards mounted', () => {
    const { rerender } = render(<Chat agent="support" detail="focus" />);

    expect(document.querySelectorAll('[data-part="tool"]')).toHaveLength(2);
    expect(tools()).toHaveLength(0);

    rerender(<Chat agent="support" detail="verbose" />);

    expect(tools()).toHaveLength(2);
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

  it.each(['normal', 'focus'] as const)(
    'shows a call stopped mid-run as its own Stopped row at %s, out of the folded line',
    (level) => {
      state.status = 'streaming';

      state.messages = [
        {
          ...reply,
          parts: [
            reply.parts[2],
            reply.parts[0],
            reply.parts[1],
            {
              type: 'tool-read_page',
              toolCallId: 'c',
              state: 'input-available',
              input: { url: 'c' },
            },
          ],
        },
      ];

      const { rerender } = render(<Chat agent="support" detail={level} />);

      fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
      state.status = 'ready';
      rerender(<Chat agent="support" detail={level} />);

      const shown = [...tools()];

      expect(shown).toHaveLength(1);
      expect(shown[0]?.textContent).toContain('Stopped');
      expect(lines()).toHaveLength(level === 'normal' ? 1 : 0);
    },
  );
});

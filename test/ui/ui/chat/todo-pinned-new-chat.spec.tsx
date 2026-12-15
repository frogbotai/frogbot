import { act, fireEvent, render } from '@testing-library/react';
import type { ChatInit, UIMessage } from 'ai';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  messages: [] as UIMessage[],
  status: 'ready' as 'ready' | 'streaming' | 'submitted',
  detail: 'normal' as 'verbose' | 'normal' | 'focus',
  adapter: undefined as unknown,
  renderers: [] as unknown[],
  init: undefined as unknown,
  onChatId: undefined as unknown,
  doc: undefined as unknown,
}));

vi.mock('@ai-sdk/react', () => ({
  useChat: (init: ChatInit<UIMessage>) => (
    (state.init = init),
    {
      status: state.status,
      messages: state.messages,
      sendMessage: vi.fn(),
      stop: vi.fn(),
      setMessages: vi.fn(),
      addToolOutput: vi.fn(),
      addToolApprovalResponse: vi.fn(),
      clearError: vi.fn(),
    }
  ),
}));

vi.mock('../../../../packages/ui/src/chat/provider', () => ({
  useChatProvider: () => ({
    adapter: (state.adapter ??= {
      createTransport: (o: { onChatId: (id: string) => void }) => (
        (state.onChatId = o.onChatId),
        {}
      ),
      loadMessages: vi.fn(),
    }),
    detail: state.detail,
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
          toolLabels: { write_todos: 'Update to-dos', read_todos: 'Read to-dos' },
        },
      ],
    },
    toolRenderers: state.renderers,
    dataRenderers: [],
    commands: [],
  }),
}));

vi.mock('../../../../packages/ui/src/chat/use-chat', () => ({
  useChatMessages: () => ({ messages: [], queued: [], loadedChatId: undefined, loading: false }),
}));

vi.mock('../../../../packages/ui/src/chat/use-chats', () => ({
  emitChatMutation: vi.fn(),
  useChatDocument: ({ chatId }: { chatId?: string | number }) => {
    if (chatId !== undefined) state.doc = { id: chatId, agent: 'support' };

    return { chat: state.doc, refresh: vi.fn() };
  },
  useChats: () => ({ docs: [], loading: false, refresh: vi.fn() }),
}));

import { Chat } from '../../../../packages/ui/src/chat/chat';
import type { Todo } from '../../../../packages/ui/src/chat/chat-todos';
import { TodoToolRender } from '../../../../packages/ui/src/chat/todo-tool-render';

state.renderers = [
  { kind: 'write_todos', render: TodoToolRender },
  { kind: 'read_todos', render: TodoToolRender },
];

type Part = UIMessage['parts'][number];

const plan = (...statuses: Todo['status'][]): Todo[] =>
  statuses.map((status, index) => ({
    content: ['Draft the copy', 'Checking the preview', 'Ship it', 'Tell the team'][index],
    status,
  }));

const write = (todos: Todo[], id: string, extra: Record<string, unknown> = {}): Part => ({
  type: 'tool-write_todos',
  toolCallId: id,
  state: 'output-available',
  input: { todos },
  output: undefined,
  ...extra,
});

const assistant = (id: string, ...parts: Part[]): UIMessage => ({ id, role: 'assistant', parts });

const header = () =>
  document.querySelector('.fb-chat__composer > .fb-todo-pinned .fb-tool-card__header');

beforeEach(() => {
  state.messages = [];
  state.status = 'ready';
  state.detail = 'normal';
  state.doc = undefined;
});

describe('the pinned card in a new chat', () => {
  it('stays open when the chat gets its id mid-turn', () => {
    state.status = 'streaming';
    state.messages = [assistant('a', write(plan('completed', 'in_progress', 'pending'), '1'))];

    const { rerender } = render(<Chat agent="support" />);

    fireEvent.click(header()!);

    expect(header()!.getAttribute('aria-expanded')).toBe('true');

    act(() => {
      (state.onChatId as (id: string) => void)('42');
    });

    rerender(<Chat agent="support" />);

    expect(header()!.getAttribute('aria-expanded')).toBe('true');
  });
});

describe('a second new chat', () => {
  it("starts with its pinned card closed, not the last new chat's choice", () => {
    state.status = 'streaming';
    state.messages = [assistant('a', write(plan('completed', 'in_progress', 'pending'), '1'))];
    const onChatIdChange = vi.fn();

    const { rerender } = render(
      <Chat agent="support" chatId={undefined} onChatIdChange={onChatIdChange} />,
    );

    fireEvent.click(header()!);

    expect(header()!.getAttribute('aria-expanded')).toBe('true');

    rerender(<Chat agent="support" chatId={42} onChatIdChange={onChatIdChange} />);
    rerender(<Chat agent="support" chatId={undefined} onChatIdChange={onChatIdChange} />);

    state.messages = [assistant('b', write(plan('in_progress', 'pending'), '9'))];
    rerender(<Chat agent="support" chatId={undefined} onChatIdChange={onChatIdChange} />);

    expect(header()!.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('a turn that writes no list', () => {
  it('pins nothing when only an earlier, stopped turn wrote a list', () => {
    state.status = 'streaming';

    state.messages = [
      { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Do the plan' }] },
      assistant('a', write(plan('completed', 'in_progress', 'pending'), '1')),
      { id: 'u2', role: 'user', parts: [{ type: 'text', text: 'Unrelated: what time is it?' }] },
      assistant('b', { type: 'text', text: 'It is' }),
    ];

    render(<Chat agent="support" />);

    expect(header()).toBeNull();
  });
});

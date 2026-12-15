import { act, fireEvent, render } from '@testing-library/react';
import type { ChatInit, UIMessage } from 'ai';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  messages: [] as UIMessage[],
  status: 'ready' as 'ready' | 'streaming' | 'submitted',
  detail: 'normal' as 'verbose' | 'normal' | 'focus',
  saved: undefined as unknown,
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
    if (chatId !== undefined) state.doc = { id: chatId, agent: 'support', todos: state.saved };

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

const row = () => document.querySelector('.fb-chat__composer > .fb-todo-row');

beforeEach(() => {
  state.messages = [];
  state.status = 'ready';
  state.detail = 'normal';
  state.saved = undefined;
  state.doc = undefined;
});

describe('clearing a new chat after it got its id', () => {
  it("drops the plan row, never showing the earlier chat's saved list", async () => {
    state.status = 'streaming';
    const todos = plan('completed', 'in_progress', 'pending');
    state.messages = [assistant('a', write(todos, '1'))];
    state.saved = todos;
    const onChange = vi.fn();

    const { rerender } = render(
      <Chat agent="support" chatId={undefined} onChatIdChange={onChange} />,
    );

    fireEvent.click(row()!.querySelector('button')!);
    state.status = 'ready';

    act(() => {
      (state.onChatId as (id: string) => void)('42');

      (state.init as ChatInit<UIMessage>).onFinish!({
        isAbort: false,
        isDisconnect: false,
        isError: false,
        message: state.messages[0],
        messages: state.messages,
      });
    });

    rerender(<Chat agent="support" chatId="42" onChatIdChange={onChange} />);
    await act(async () => {});

    expect(row()!.querySelector('button')!.getAttribute('aria-expanded')).toBe('true');

    state.messages = [];
    rerender(<Chat agent="support" chatId={undefined} onChatIdChange={onChange} />);
    await act(async () => {});

    expect(row()).toBeNull();
  });
});

describe('the plan row in a new chat', () => {
  it('keeps the plan row open when the first turn ends and the chat gets its id', () => {
    state.status = 'streaming';
    state.messages = [assistant('a', write(plan('completed', 'in_progress', 'pending'), '1'))];

    const { rerender } = render(<Chat agent="support" />);

    fireEvent.click(row()!.querySelector('button')!);

    expect(row()!.querySelector('button')!.getAttribute('aria-expanded')).toBe('true');

    state.status = 'ready';

    act(() => {
      (state.onChatId as (id: string) => void)('42');

      (state.init as ChatInit<UIMessage>).onFinish!({
        isAbort: false,
        isDisconnect: false,
        isError: false,
        message: state.messages[0],
        messages: state.messages,
      });
    });

    rerender(<Chat agent="support" />);

    expect(row()!.querySelector('button')!.getAttribute('aria-expanded')).toBe('true');
  });
});

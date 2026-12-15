import { fireEvent, render, screen } from '@testing-library/react';
import type { ChatInit, UIMessage } from 'ai';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  messages: [] as UIMessage[],
  status: 'ready' as 'ready' | 'streaming' | 'submitted',
  detail: 'normal' as 'verbose' | 'normal' | 'focus',
  saved: undefined as unknown,
  adapter: undefined as unknown,
  renderers: [] as unknown[],
}));

vi.mock('@ai-sdk/react', () => ({
  useChat: (_: ChatInit<UIMessage>) => ({
    status: state.status,
    messages: state.messages,
    sendMessage: vi.fn(),
    stop: vi.fn(),
    setMessages: vi.fn(),
    addToolOutput: vi.fn(),
    addToolApprovalResponse: vi.fn(),
    clearError: vi.fn(),
  }),
}));

vi.mock('../../../../packages/ui/src/chat/provider', () => ({
  useChatProvider: () => ({
    adapter: (state.adapter ??= { createTransport: () => ({}), loadMessages: vi.fn() }),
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
  useChatDocument: () => ({
    refresh: vi.fn(),
    chat: state.saved === undefined ? undefined : { id: 'c', agent: 'support', todos: state.saved },
  }),
  useChats: () => ({ docs: [], loading: false, refresh: vi.fn() }),
}));

import { Chat } from '../../../../packages/ui/src/chat/chat';
import {
  isFinishedPlan,
  type Todo,
  todoList,
  todoSummary,
} from '../../../../packages/ui/src/chat/chat-todos';
import { TodoRow } from '../../../../packages/ui/src/chat/todo-row';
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

const read = (todos: Todo[], id: string): Part => ({
  type: 'tool-read_todos',
  toolCallId: id,
  state: 'output-available',
  input: {},
  output: todos,
});

const text = (value: string): Part => ({ type: 'text', text: value, state: 'done' });

const assistant = (id: string, ...parts: Part[]): UIMessage => ({ id, role: 'assistant', parts });

const row = () => document.querySelector('.fb-chat__composer > .fb-todo-row');
const checklists = () => document.querySelectorAll('.fb-todo-row');
const label = (node: Element | null | undefined) => node?.querySelector('button')?.textContent;
const visibleTools = () => document.querySelectorAll('[data-part="tool"]:not([hidden] *)');

beforeEach(() => {
  state.messages = [];
  state.status = 'ready';
  state.detail = 'normal';
  state.saved = undefined;
});

describe('todoList', () => {
  it('takes the latest finished write or read, skipping streaming, failed and denied calls', () => {
    const first = plan('in_progress', 'pending', 'pending');
    const second = plan('completed', 'in_progress', 'pending');

    expect(
      todoList({
        messages: [
          assistant('a', write(first, '1'), read(second, '2')),
          assistant(
            'b',
            write(plan('completed'), '3', { state: 'input-streaming' }),
            write(plan('completed'), '4', { state: 'output-error', errorText: 'nope' }),
            write(plan('completed'), '5', { state: 'output-denied', approval: { id: 'x' } }),
          ),
        ],
        saved: plan('completed'),
      }),
    ).toEqual(second);
  });

  it('uses the saved list only while there are no messages', () => {
    const saved = plan('completed', 'in_progress');

    expect(todoList({ messages: [], saved })).toEqual(saved);
    expect(todoList({ messages: [assistant('a', text('Edited'))], saved })).toEqual([]);
    expect(todoList({ messages: [], saved: null })).toEqual([]);
  });

  it('names the task in progress, else the next pending one', () => {
    expect(todoSummary(plan('completed', 'pending', 'in_progress'))).toMatchObject({
      done: 1,
      total: 3,
      current: { content: 'Ship it' },
    });
    expect(todoSummary(plan('completed', 'pending')).current?.content).toBe('Checking the preview');
    expect(todoSummary(plan('completed')).current).toBeUndefined();
  });

  it('marks only the finished write that completes a plan', () => {
    const done = write(plan('completed', 'completed'), '1');

    expect(isFinishedPlan(done as never)).toBe(true);
    expect(isFinishedPlan(write(plan('completed', 'pending'), '2') as never)).toBe(false);
    expect(isFinishedPlan(read(plan('completed'), '3') as never)).toBe(false);
    expect(isFinishedPlan({ ...done, state: 'input-available' } as never)).toBe(false);
    expect(isFinishedPlan(write([], '4') as never)).toBe(false);
  });
});

describe('TodoRow', () => {
  const todos = plan('completed', 'in_progress', 'pending');

  it('reads "<done> of <total> done · <task>" and opens to labelled items', () => {
    render(<TodoRow running todos={todos} />);

    const button = screen.getByRole('button', { name: /1 of 3 done/ });
    const list = document.getElementById(button.getAttribute('aria-controls')!)!;

    expect(button.textContent).toBe('1 of 3 done · Checking the preview');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(list.closest('[hidden]')).toBeTruthy();

    fireEvent.click(button);

    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(list.closest('[hidden]')).toBeNull();
    expect(
      [...list.querySelectorAll('li')].map((item) => [
        item.getAttribute('aria-label'),
        item.getAttribute('dir'),
      ]),
    ).toEqual([
      ['Draft the copy, completed', 'auto'],
      ['Checking the preview, in progress', 'auto'],
      ['Ship it, pending', 'auto'],
    ]);
  });

  it('makes only the done count live', () => {
    render(<TodoRow running todos={todos} />);

    const live = [...document.querySelectorAll('[aria-live]')];

    expect(live.map((node) => [node.getAttribute('aria-live'), node.textContent])).toEqual([
      ['polite', '1 of 3 done'],
    ]);
    expect(document.querySelector('.fb-todo-row__text')?.getAttribute('dir')).toBe('auto');
  });

  it('closes on Escape and gives focus back to its button', () => {
    render(<TodoRow running todos={todos} />);

    const button = screen.getByRole('button', { name: /1 of 3 done/ });
    fireEvent.click(button);
    fireEvent.keyDown(document.querySelector('.fb-todo-row li')!, { key: 'Escape' });

    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);
  });

  it('spins the task in progress only while the agent runs', () => {
    const { rerender } = render(<TodoRow running todos={todos} />);

    expect(document.querySelectorAll('.fb-glow-spinner')).toHaveLength(2);
    expect(document.querySelectorAll('.fb-todo-tool__status--idle')).toHaveLength(0);

    rerender(<TodoRow running={false} todos={todos} />);

    expect(document.querySelectorAll('.fb-glow-spinner')).toHaveLength(0);
    expect(document.querySelectorAll('.fb-todo-tool__status--idle')).toHaveLength(2);
    expect(screen.getByRole('button').textContent).toBe('1 of 3 done · Checking the preview');
  });

  it('scrolls the new task in progress into view while open', () => {
    const { rerender } = render(<TodoRow running todos={todos} />);
    fireEvent.click(screen.getByRole('button'));

    const items = [...document.querySelectorAll('.fb-todo-row li')];
    const scrolls = items.map((item) => {
      const scrollIntoView = vi.fn();
      Object.defineProperty(item, 'scrollIntoView', { value: scrollIntoView });

      return scrollIntoView;
    });

    rerender(<TodoRow running todos={plan('completed', 'completed', 'in_progress')} />);

    expect(scrolls.map((scroll) => scroll.mock.calls)).toEqual([[], [], [[{ block: 'nearest' }]]]);
  });
});

describe('TodoToolRender', () => {
  it('shows a failed write as its error with no list from its input', () => {
    render(
      <TodoToolRender
        part={{
          type: 'dynamic-tool',
          toolName: 'write_todos',
          toolCallId: '1',
          state: 'output-error',
          input: { todos: plan('completed', 'completed') },
          errorText: 'Chat not found',
        }}
      />,
    );

    expect(document.querySelector('.fb-tool-card')?.textContent).toContain('Chat not found');
    expect(document.querySelector('.fb-todo-row')).toBeNull();
    expect(screen.queryByText('Draft the copy')).toBeNull();
  });
});

describe('the chat checklist', () => {
  const working = [
    write(plan('pending', 'pending', 'pending'), 'w1'),
    write(plan('completed', 'pending', 'pending'), 'w2'),
    write(plan('completed', 'in_progress', 'pending'), 'w3'),
    read(plan('completed', 'in_progress', 'pending'), 'r1'),
  ];

  it('shows one checklist, above the status, with the calls folded at Normal', () => {
    state.messages = [assistant('a', text('Planning.'), ...working, text('On it.'))];

    render(<Chat agent="support" />);

    expect(checklists()).toHaveLength(1);
    expect(label(row())).toBe('1 of 3 done · Checking the preview');
    expect(document.querySelector('.fb-chat__composer')?.firstElementChild).toBe(row());
    expect(visibleTools()).toHaveLength(0);
    expect(document.querySelectorAll('[data-part="run"]')).toHaveLength(1);
  });

  it('updates in place and stays open as tasks are added, reordered and removed', () => {
    state.messages = [assistant('a', ...working)];

    const { rerender } = render(<Chat agent="support" />);
    const before = row();
    fireEvent.click(screen.getByRole('button', { name: /1 of 3 done/ }));

    state.messages = [
      assistant(
        'a',
        ...working,
        write(
          [
            { content: 'Ship it', status: 'pending' },
            { content: 'Checking the preview', status: 'in_progress' },
            { content: 'Tell the team', status: 'pending' },
          ],
          'w4',
        ),
      ),
    ];

    rerender(<Chat agent="support" />);

    expect(row()).toBe(before);
    expect(row()?.querySelector('button')?.getAttribute('aria-expanded')).toBe('true');
    expect([...row()!.querySelectorAll('li')].map((item) => item.textContent)).toEqual([
      'Ship it',
      'Checking the preview',
      'Tell the team',
    ]);
  });

  it('leaves the row unchanged on a failed or streaming write, and shows the failure on its own', () => {
    state.messages = [
      assistant(
        'a',
        ...working,
        write(plan('completed', 'completed', 'completed'), 'w4', {
          state: 'output-error',
          errorText: 'Chat not found',
        }),
        write(plan('completed', 'completed', 'completed'), 'w5', {
          state: 'input-streaming',
          output: undefined,
        }),
      ),
    ];

    render(<Chat agent="support" />);

    expect(label(row())).toBe('1 of 3 done · Checking the preview');
    expect(checklists()).toHaveLength(1);
    expect(
      [...visibleTools()].filter((tool) => tool.textContent?.includes('Chat not found')),
    ).toHaveLength(1);
  });

  it('shows the saved list before messages load, and no row once messages hold no to-do call', () => {
    state.saved = plan('completed', 'in_progress');

    const { rerender } = render(<Chat agent="support" chatId="c" />);

    expect(label(row())).toBe('1 of 2 done · Checking the preview');

    state.messages = [assistant('a', text('Edited away.'))];
    rerender(<Chat agent="support" chatId="c" />);

    expect(row()).toBeNull();
  });

  it.each(['verbose', 'normal', 'focus'] as const)(
    'turns a finished plan into one closed line at %s, which a new plan leaves alone',
    (level) => {
      state.detail = level;

      state.messages = [
        assistant('a', ...working, write(plan('completed', 'completed', 'completed'), 'w4')),
      ];

      const { rerender } = render(<Chat agent="support" />);

      expect(row()).toBeNull();
      expect(checklists()).toHaveLength(1);
      expect(label(checklists()[0])).toBe('3 of 3 done');
      expect(checklists()[0]?.querySelector('button')?.getAttribute('aria-expanded')).toBe('false');

      state.messages = [
        ...state.messages,
        assistant('b', write([{ content: 'Draft the email', status: 'in_progress' }], 'n1')),
      ];

      rerender(<Chat agent="support" />);

      expect(label(row())).toBe('0 of 1 done · Draft the email');
      expect([...checklists()].map(label)).toEqual([
        '3 of 3 done',
        '0 of 1 done · Draft the email',
      ]);
    },
  );

  it('keeps each chat to its own list', () => {
    state.messages = [assistant('a', ...working)];

    const { rerender } = render(<Chat agent="support" chatId="one" />);
    fireEvent.click(screen.getByRole('button', { name: /1 of 3 done/ }));

    state.messages = [assistant('b', write([{ content: 'Other', status: 'pending' }], 'o1'))];
    rerender(<Chat agent="support" chatId="two" />);

    expect(label(row())).toBe('0 of 1 done · Other');
    expect(row()?.querySelector('button')?.getAttribute('aria-expanded')).toBe('false');
  });

  it('spins only while the turn streams', () => {
    state.messages = [assistant('a', ...working)];
    state.status = 'streaming';

    const { rerender } = render(<Chat agent="support" />);

    expect(row()?.querySelector('.fb-glow-spinner')).toBeTruthy();

    state.status = 'ready';
    rerender(<Chat agent="support" />);

    expect(row()?.querySelector('.fb-glow-spinner')).toBeNull();
    expect(row()?.querySelector('.fb-todo-tool__status--idle')).toBeTruthy();
  });
});

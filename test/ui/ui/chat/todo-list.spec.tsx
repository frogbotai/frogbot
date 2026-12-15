import { fireEvent, render, screen } from '@testing-library/react';
import type { ChatInit, UIMessage } from 'ai';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  messages: [] as UIMessage[],
  status: 'ready' as 'ready' | 'streaming' | 'submitted',
  detail: 'normal' as 'verbose' | 'normal' | 'focus',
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
  useChatDocument: () => ({ refresh: vi.fn(), chat: undefined }),
  useChats: () => ({ docs: [], loading: false, refresh: vi.fn() }),
}));

import { Chat } from '../../../../packages/ui/src/chat/chat';
import {
  activeTodo,
  foldedTodos,
  type Todo,
  todoCards,
  todoList,
} from '../../../../packages/ui/src/chat/chat-todos';
import { TodoToolRender } from '../../../../packages/ui/src/chat/todo-tool-render';

state.renderers = [
  { kind: 'write_todos', render: TodoToolRender },
  { kind: 'read_todos', render: TodoToolRender },
];

type Part = UIMessage['parts'][number];

const names = ['Draft the copy', 'Checking the preview', 'Ship it', 'Tell the team'];

const plan = (...statuses: Todo['status'][]): Todo[] =>
  statuses.map((status, index) => ({ content: names[index] ?? `Step ${index + 1}`, status }));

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

const pinned = () => document.querySelector<HTMLElement>('.fb-chat__composer > .fb-todo-pinned');
const cards = () =>
  [...document.querySelectorAll<HTMLElement>('.fb-message-list .fb-tool-card')].filter(
    (card) =>
      !card.closest('[hidden]') &&
      card.querySelector('.fb-tool-card__title')?.textContent === 'Task List',
  );

const header = (node: Element | null | undefined) =>
  node?.querySelector<HTMLElement>('.fb-tool-card__header');

const items = (node: Element | null | undefined) =>
  [...(node?.querySelectorAll('li') ?? [])].map((item) => item.textContent);

const nine = (active: number): Todo[] =>
  Array.from({ length: 9 }, (_, index) => ({
    content: `Step ${index + 1}`,
    status: index < active ? 'completed' : index === active ? 'in_progress' : 'pending',
  }));

beforeEach(() => {
  state.messages = [];
  state.status = 'ready';
  state.detail = 'normal';
});

describe('the to-do helpers', () => {
  it('takes the latest finished write or read, skipping streaming, failed and denied calls', () => {
    const latest = plan('completed', 'in_progress');

    expect(
      todoList([
        assistant(
          'a',
          write(plan('pending'), '1'),
          read(latest, '2'),
          write(plan('completed'), '3', { state: 'output-error', errorText: 'no' }),
          write(plan('completed'), '4', { state: 'input-streaming' }),
          write(plan('completed'), '5', { state: 'output-denied' }),
        ),
      ]),
    ).toEqual(latest);
    expect(todoList([assistant('a', text('none'))])).toEqual([]);
  });

  it("maps each message's first working write to the list the message ends on", () => {
    const end = plan('completed', 'completed', 'in_progress');
    const map = todoCards([
      assistant(
        'a',
        write(plan('pending'), 'x', { state: 'output-error', errorText: 'no' }),
        write(plan('in_progress', 'pending', 'pending'), 'w1'),
        write(end, 'w2'),
        write(plan('completed'), 'w3', { state: 'input-streaming' }),
      ),
      assistant('b', read(end, 'r1')),
      assistant('c', write(plan('in_progress'), 'n1')),
    ]);

    expect([...map.keys()]).toEqual(['w1', 'n1']);
    expect(map.get('w1')).toEqual(end);
  });

  it('starts a new card when a write replaces a finished list, each ending on its own list', () => {
    const done = plan('completed', 'completed');
    const next = plan('in_progress');
    const map = todoCards([
      assistant(
        'a',
        write(plan('in_progress', 'pending'), 'w1'),
        write(done, 'w2'),
        write(next, 'n1'),
      ),
    ]);

    expect(Object.fromEntries(map)).toEqual({ w1: done, n1: next });
  });

  it('names the step in progress, else the next pending one', () => {
    expect(activeTodo(plan('completed', 'in_progress', 'pending'))?.index).toBe(1);
    expect(activeTodo(plan('completed', 'pending', 'pending'))?.index).toBe(1);
    expect(activeTodo(plan('completed', 'completed'))).toBeUndefined();
  });

  it('folds all but the last 2 of the finished steps that lead the list', () => {
    expect(foldedTodos(nine(5))).toBe(3);
    expect(foldedTodos(nine(2))).toBe(0);
    expect(foldedTodos(nine(9))).toBe(7);
    expect(foldedTodos(plan('completed', 'pending', 'completed', 'completed'))).toBe(0);
  });
});

describe('the pinned card', () => {
  const working = [
    write(plan('in_progress', 'pending', 'pending'), 'w1'),
    write(plan('completed', 'in_progress', 'pending'), 'w2'),
    read(plan('completed', 'in_progress', 'pending'), 'r1'),
  ];

  it('shows the active step and "n of total" first in the composer while a turn runs, closed', () => {
    state.status = 'streaming';
    state.messages = [assistant('a', text('Planning.'), ...working)];

    render(<Chat agent="support" />);

    const card = pinned();

    expect(document.querySelector('.fb-chat__composer')?.firstElementChild).toBe(card);
    expect(card?.querySelector('.fb-tool-card__title')?.textContent).toBe('Checking the preview');
    expect(card?.querySelector('.fb-tool-card__subtitle')?.textContent).toBe('2 of 3');
    expect(card?.querySelector('.fb-tool-card__icon .fb-glow-spinner')).toBeTruthy();
    expect(header(card)?.getAttribute('aria-expanded')).toBe('false');
  });

  it('opens to the list with the active step marked and spinning', () => {
    state.status = 'streaming';
    state.messages = [assistant('a', ...working)];

    render(<Chat agent="support" />);
    fireEvent.click(header(pinned())!);

    const active = pinned()!.querySelector('li[data-active]');

    expect(items(pinned())).toEqual(['Draft the copy', 'Checking the preview', 'Ship it']);
    expect(active?.textContent).toBe('Checking the preview');
    expect(active?.querySelector('.fb-glow-spinner')).toBeTruthy();
    expect(
      pinned()!.querySelector('li[data-status="completed"] .fb-todo-tool__check'),
    ).toBeTruthy();
  });

  it('goes away when the turn ends, leaving the Task List card in the chat', () => {
    state.status = 'streaming';
    state.messages = [assistant('a', ...working)];

    const { rerender } = render(<Chat agent="support" />);

    expect(pinned()).toBeTruthy();

    state.status = 'ready';
    rerender(<Chat agent="support" />);

    expect(pinned()).toBeNull();
    expect(cards()).toHaveLength(1);
  });

  it('shows nothing with no list or no step left', () => {
    state.status = 'streaming';
    state.messages = [assistant('a', text('No plan.'))];

    const { rerender } = render(<Chat agent="support" />);

    expect(pinned()).toBeNull();

    state.messages = [assistant('a', write(plan('completed', 'completed'), 'w1'))];
    rerender(<Chat agent="support" />);

    expect(pinned()).toBeNull();
  });

  it('remembers open or closed per chat, across turns', () => {
    state.status = 'streaming';
    state.messages = [assistant('a', ...working)];

    const { rerender } = render(<Chat agent="support" chatId="one" />);
    fireEvent.click(header(pinned())!);

    state.status = 'ready';
    rerender(<Chat agent="support" chatId="one" />);
    state.status = 'streaming';
    rerender(<Chat agent="support" chatId="one" />);

    expect(header(pinned())?.getAttribute('aria-expanded')).toBe('true');

    state.messages = [assistant('b', write(plan('in_progress'), 'o1'))];
    rerender(<Chat agent="support" chatId="two" />);

    expect(header(pinned())?.getAttribute('aria-expanded')).toBe('false');

    state.messages = [assistant('a', ...working)];
    rerender(<Chat agent="support" chatId="one" />);

    expect(header(pinned())?.getAttribute('aria-expanded')).toBe('true');
  });

  it('updates in place as tasks are added, reordered and removed', () => {
    state.status = 'streaming';
    state.messages = [assistant('a', ...working)];

    const { rerender } = render(<Chat agent="support" />);
    const before = pinned();
    fireEvent.click(header(before)!);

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

    expect(pinned()).toBe(before);
    expect(items(pinned())).toEqual(['Ship it', 'Checking the preview', 'Tell the team']);
    expect(pinned()!.querySelector('.fb-tool-card__subtitle')?.textContent).toBe('2 of 3');
  });

  it('ignores a failed or streaming write', () => {
    state.status = 'streaming';

    state.messages = [
      assistant(
        'a',
        ...working,
        write(plan('completed', 'completed', 'in_progress'), 'w4', {
          state: 'output-error',
          errorText: 'Chat not found',
        }),
        write(plan('completed', 'completed', 'in_progress'), 'w5', { state: 'input-streaming' }),
      ),
    ];

    render(<Chat agent="support" />);

    expect(pinned()!.querySelector('.fb-tool-card__title')?.textContent).toBe(
      'Checking the preview',
    );
  });

  it('scrolls the new active step into view while open', () => {
    state.status = 'streaming';
    state.messages = [assistant('a', write(nine(5), 'w1'))];

    const { rerender } = render(<Chat agent="support" />);
    fireEvent.click(header(pinned())!);

    const scrolls = new Map<string | null, ReturnType<typeof vi.fn>>();

    for (const item of pinned()!.querySelectorAll('li')) {
      const scrollIntoView = vi.fn();
      Object.defineProperty(item, 'scrollIntoView', { value: scrollIntoView });
      scrolls.set(item.textContent, scrollIntoView);
    }

    state.messages = [assistant('a', write(nine(5), 'w1'), write(nine(6), 'w2'))];
    rerender(<Chat agent="support" />);

    expect(scrolls.get('Step 7')?.mock.calls).toEqual([[{ block: 'nearest' }]]);
    expect(scrolls.get('Step 6')?.mock.calls).toEqual([]);
  });
});

describe('the Task List card in the chat', () => {
  it('draws one closed card per turn with the list the turn ends on, folding the other calls', () => {
    state.messages = [
      assistant(
        'a',
        text('Planning.'),
        write(plan('in_progress', 'pending', 'pending'), 'w1'),
        text('First done.'),
        write(plan('completed', 'in_progress', 'pending'), 'w2'),
        read(plan('completed', 'in_progress', 'pending'), 'r1'),
        write(plan('completed', 'completed', 'completed'), 'w3'),
      ),
    ];

    render(<Chat agent="support" />);

    expect(cards()).toHaveLength(1);
    expect(cards()[0].querySelector('.fb-tool-card__subtitle')?.textContent).toBe('3 steps');
    expect(header(cards()[0])?.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(header(cards()[0])!);

    expect(
      [...cards()[0].querySelectorAll('li')].every(
        (item) => item.getAttribute('data-status') === 'completed',
      ),
    ).toBe(true);
  });

  it("keeps an earlier turn's card when a new plan starts", () => {
    state.messages = [
      assistant('a', write(plan('completed', 'completed'), 'w1')),
      assistant('b', write([{ content: 'Draft the email', status: 'in_progress' }], 'n1')),
    ];

    render(<Chat agent="support" />);

    expect(
      cards().map((card) => card.querySelector('.fb-tool-card__subtitle')?.textContent),
    ).toEqual(['2 steps', '1 step']);
  });

  it('shows a failed write as its error with no list from its input', () => {
    state.messages = [
      assistant(
        'a',
        write(plan('in_progress'), 'w1'),
        write(plan('completed'), 'w2', { state: 'output-error', errorText: 'Chat not found' }),
      ),
    ];

    render(<Chat agent="support" />);

    const failed = document.querySelector('[data-part="tool"][data-status="error"]');

    expect(failed?.textContent).toContain('Chat not found');
    expect(failed?.querySelector('li')).toBeNull();
  });

  it('folds long lists in the chat and the pinned card alike, remembering the choice', () => {
    state.status = 'streaming';
    state.messages = [assistant('a', write(nine(5), 'w1'))];

    render(<Chat agent="support" />);
    fireEvent.click(header(pinned())!);
    fireEvent.click(header(cards()[0])!);

    for (const node of [pinned(), cards()[0]]) {
      expect(screen.getAllByRole('button', { name: '3 earlier steps' })).toHaveLength(2);
      expect(items(node)).toEqual(['Step 4', 'Step 5', 'Step 6', 'Step 7', 'Step 8', 'Step 9']);
    }

    fireEvent.click(pinned()!.querySelector('.fb-todo-tool__fold')!);

    for (const node of [pinned(), cards()[0]]) {
      const fold = node!.querySelector('.fb-todo-tool__fold');

      expect(fold?.textContent).toBe('Hide earlier steps');
      expect(fold?.getAttribute('aria-expanded')).toBe('true');
      expect(items(node)).toHaveLength(9);
    }
  });

  it('keeps a finished plan in its own card when a new plan starts later in the same turn', () => {
    state.messages = [
      assistant(
        'a',
        write(plan('in_progress', 'pending', 'pending'), 'w1'),
        write(plan('completed', 'completed', 'completed'), 'w2'),
        text('First plan done, starting the second.'),
        write([{ content: 'Draft the email', status: 'in_progress' }], 'n1'),
      ),
    ];

    render(<Chat agent="support" />);

    const lists = cards().map((card) => {
      fireEvent.click(header(card)!);

      return items(card);
    });

    expect(lists).toEqual([
      ['Draft the copy', 'Checking the preview', 'Ship it'],
      ['Draft the email'],
    ]);
  });

  it("titles a folded to-do step line with the tool's label", () => {
    state.messages = [
      assistant(
        'a',
        text('Planning.'),
        write(plan('in_progress', 'pending'), 'w1'),
        text('Working.'),
        {
          type: 'tool-read_page',
          toolCallId: 'a',
          state: 'output-available',
          input: {},
          output: 'ok',
        },
        write(plan('completed', 'in_progress'), 'w2'),
        read(plan('completed', 'in_progress'), 'r1'),
        text('Done.'),
      ),
    ];

    render(<Chat agent="support" />);
    fireEvent.click(document.querySelector<HTMLElement>('.fb-part-run [aria-expanded="false"]')!);

    const titles = [
      ...document.querySelectorAll('.fb-part-run .fb-tool-card--line .fb-tool-card__title'),
    ].map((node) => node.textContent);

    expect(titles).toEqual(['read_page', 'Update to-dos', 'Read to-dos']);
  });
});

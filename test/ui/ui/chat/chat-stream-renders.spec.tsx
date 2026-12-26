import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { UIMessage, UIMessageChunk } from 'ai';
import type * as React from 'react';
import { createContext, use, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const oracle = vi.hoisted(() => ({ everyRow: false }));

vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof React>();

  const memo = <P extends object>(
    component: React.FunctionComponent<P>,
    areEqual?: (before: Readonly<P>, after: Readonly<P>) => boolean,
  ) =>
    react.memo(
      component,
      areEqual && ((before, after) => !oracle.everyRow && areEqual(before, after)),
    );

  return { ...react, memo };
});

import type { ChatPlatformAdapter } from '../../../../packages/ui/src/chat/adapter';
import {
  Chat,
  type ChatProps,
  type MessageActionsSlotProps,
} from '../../../../packages/ui/src/chat/chat';
import { MessageParts } from '../../../../packages/ui/src/chat/message-parts';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';
import type { ToolRendererProps } from '../../../../packages/ui/src/chat/tool-registry';
import { press, type } from './composerEditor';

const TextTone = createContext('calm');

const renders = new Map<string, number>();
const sent = vi.fn();

let turns: ReadableStreamDefaultController<UIMessageChunk>[] = [];
let setTone: (tone: string) => void;

function count(key: string) {
  renders.set(key, (renders.get(key) ?? 0) + 1);
}

function Probe({ part, addToolOutput, dismiss }: ToolRendererProps) {
  count(part.toolCallId);

  return (
    <div data-probe={part.toolCallId} data-tone={use(TextTone)}>
      {part.state} {JSON.stringify(part.input)}
      {addToolOutput && <button onClick={() => void addToolOutput('blue')}>Pick blue</button>}
      {dismiss && <button onClick={() => void dismiss()}>Skip</button>}
    </div>
  );
}

function Slot({ defaultActions, message, pending }: MessageActionsSlotProps) {
  count(message.id);

  return (
    <div data-slot-tone={use(TextTone)} data-pending={pending}>
      {message.parts.length} parts {defaultActions}
    </div>
  );
}

const todos = (first: string, second: string) => ({
  todos: [
    { content: 'Read the brief', status: first },
    { content: 'Write the plan', status: second },
  ],
});

const history: UIMessage[] = [
  { id: 'user-1', role: 'user', parts: [{ type: 'text', text: 'Plan the launch' }] },
  {
    id: 'reply-1',
    role: 'assistant',
    parts: [
      { type: 'reasoning', text: 'Look it up first.', state: 'done' },
      {
        type: 'tool-find_records',
        toolCallId: 'old-find',
        state: 'output-available',
        input: { collection: 'tasks' },
        output: { docs: [] },
      },
      {
        type: 'tool-write_todos',
        toolCallId: 'old-todos',
        state: 'output-available',
        input: todos('completed', 'in_progress'),
        output: 'ok',
      },
      {
        type: 'tool-probe',
        toolCallId: 'old-probe',
        state: 'output-available',
        input: { step: 1 },
        output: 'ok',
      },
      { type: 'text', text: '**Done**, see [the plan](https://example.com).', state: 'done' },
    ],
  },
  { id: 'user-2', role: 'user', parts: [{ type: 'text', text: 'Thanks' }] },
  { id: 'reply-2', role: 'assistant', parts: [{ type: 'text', text: 'Welcome.' }] },
];

const settlement = (state: 'output-denied' | 'output-error', toolCallId: string, tool: string) => ({
  status: 'settled' as const,
  allSettled: true,
  part: {
    type: `tool-${tool}` as const,
    toolCallId,
    input: { step: 2 },
    ...(state === 'output-denied'
      ? { state, approval: { id: 'approval-1', approved: false as const } }
      : { state, errorText: 'Skipped' }),
  },
});

function chatAdapter(): ChatPlatformAdapter {
  return {
    loadManifest: () =>
      Promise.resolve({
        defaultAgent: 'local',
        transcribe: false,
        agents: [
          {
            slug: 'local',
            label: 'Local',
            source: 'config',
            defaultModel: 'openai/gpt-4o',
            models: ['openai/gpt-4o'],
            toolLabels: { find_records: 'Find records' },
            composerTools: ['docked'],
          },
        ],
      }),
    createTransport: () => ({
      sendMessages: (request) => {
        sent(request.messages.map(({ role }) => role));

        return Promise.resolve(
          new ReadableStream<UIMessageChunk>({
            start: (controller) => {
              turns.push(controller);
            },
          }),
        );
      },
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
    getChat: (id) => Promise.resolve({ id, agent: 'local', title: 'Chat', lastMessageAt: '' }),
    loadMessages: (id) =>
      Promise.resolve({
        messages: structuredClone(id === 'branch' ? history.slice(0, 2) : history),
        queued: [],
        summaries: { 'old-find+1': 'Looked up the tasks' },
      }),
    branchChat: () => Promise.resolve('branch'),
    answerApproval: (_agent, _chat, id) =>
      Promise.resolve(settlement('output-denied', id, 'delete_records')),
    dismissToolCall: (_agent, _chat, id) =>
      Promise.resolve(settlement('output-error', id, 'probe')),
    steerMessage: () => Promise.resolve(),
  };
}

const toolRenderers = [
  { kind: 'probe', render: Probe },
  { kind: 'docked', render: Probe },
];

function Host({ adapter, chat }: { adapter: ChatPlatformAdapter; chat: Partial<ChatProps> }) {
  const [tone, set] = useState('calm');

  setTone = set;

  return (
    <TextTone value={tone}>
      <ChatProvider adapter={adapter} toolRenderers={toolRenderers}>
        <Chat agent="local" defaultChatId="chat" {...chat} />
      </ChatProvider>
    </TextTone>
  );
}

function html() {
  const names = new Map<string, string>();
  const markup = document.body.innerHTML;
  const ids = [
    ...[...document.querySelectorAll<HTMLElement>('[data-message-id]')].map(
      ({ dataset }) => dataset.messageId!,
    ),
    ...(markup.match(/_r_\w+_/g) ?? []),
  ];

  for (const id of ids) if (!names.has(id)) names.set(id, `id-${names.size}`);

  return [...names].reduce((text, [id, name]) => text.replaceAll(id, name), markup);
}

type Drive = {
  step: (update?: () => void) => Promise<void>;
  stream: (...chunks: UIMessageChunk[]) => Promise<void>;
  send: (text: string) => Promise<void>;
  end: (finishReason?: 'stop' | 'tool-calls') => Promise<void>;
  click: (name: string, row?: string) => Promise<void>;
};

async function drive(scenario: (drive: Drive) => Promise<void>, chat: Partial<ChatProps>) {
  const frames: string[] = [];

  renders.clear();
  sent.mockReset();
  turns = [];

  const step: Drive['step'] = async (update) => {
    await act(async () => {
      update?.();

      for (let tick = 0; tick < 5; tick++) await new Promise((resolve) => setImmediate(resolve));
    });

    frames.push(html());
  };

  const stream: Drive['stream'] = async (...chunks) => {
    for (const chunk of chunks) {
      await step(() => turns.at(-1)!.enqueue(chunk));

      if (chunk.type === 'text-delta' && /^[\w ,.]+$/.test(chunk.delta)) {
        expect(document.body.textContent).toContain(chunk.delta.trim());
      }
    }
  };

  render(<Host adapter={chatAdapter()} chat={chat} />);
  await step();
  await step();

  await scenario({
    step,
    stream,
    send: async (text) => {
      type(text);
      await step(() => press('Enter'));
    },
    end: async (finishReason = 'stop') => {
      await stream({ type: 'finish-step' }, { type: 'finish', finishReason });
      await step(() => turns.at(-1)!.close());
    },
    click: (name, row) =>
      step(() => {
        const scope = row
          ? within(document.querySelector<HTMLElement>(`[data-message-id="${row}"]`)!)
          : screen;

        fireEvent.click(scope.getByRole('button', { name }));
      }),
  });

  cleanup();

  return frames;
}

const start: UIMessageChunk[] = [{ type: 'start', messageId: 'reply-3' }, { type: 'start-step' }];

const text = (id: string, ...words: string[]): UIMessageChunk[] => [
  { type: 'text-start', id },
  ...words.map((delta) => ({ type: 'text-delta' as const, id, delta })),
];

const call = (toolCallId: string, toolName: string, input: object): UIMessageChunk[] => {
  const json = JSON.stringify(input);
  const half = Math.ceil(json.length / 2);

  return [
    { type: 'tool-input-start', toolCallId, toolName },
    { type: 'tool-input-delta', toolCallId, inputTextDelta: json.slice(0, half) },
    { type: 'tool-input-delta', toolCallId, inputTextDelta: json.slice(half) },
    { type: 'tool-input-available', toolCallId, toolName, input },
  ];
};

const result = (toolCallId: string, output: unknown = 'ok'): UIMessageChunk => ({
  type: 'tool-output-available',
  toolCallId,
  output,
});

const approval: UIMessageChunk = {
  type: 'tool-approval-request',
  approvalId: 'approval-1',
  toolCallId: 'delete-1',
};

const scenarios: Record<string, (drive: Drive) => Promise<void>> = {
  'text, reasoning, tool calls and results': async ({ end, send, stream }) => {
    await send('Go');

    await stream(
      ...start,
      { type: 'reasoning-start', id: 'r' },
      { type: 'reasoning-delta', id: 'r', delta: 'Think ' },
      { type: 'reasoning-delta', id: 'r', delta: 'twice.' },
      { type: 'reasoning-end', id: 'r' },
      ...call('find-1', 'find_records', { collection: 'tasks' }),
      result('find-1', { docs: [{ id: 1 }] }),
      ...call('find-2', 'find_records', { collection: 'posts' }),
      { type: 'tool-output-error', toolCallId: 'find-2', errorText: 'No access' },
      { type: 'data-summary', data: { key: 'old-find+1', text: 'Checked the task list' } },
      { type: 'data-summary', data: { key: 'find-1+1', text: 'Checked tasks again' } },
      ...call('todos-1', 'write_todos', todos('in_progress', 'pending')),
      result('todos-1'),
      ...call('todos-2', 'write_todos', todos('completed', 'in_progress')),
      result('todos-2'),
      ...call('probe-1', 'probe', { step: 2 }),
      result('probe-1'),
      { type: 'finish-step' },
      { type: 'start-step' },
      ...text('t', '# Pl', 'an\n\n- on', 'e\n- two', '\n\n```\nlet a', ' = 1;\n```'),
      { type: 'text-end', id: 't' },
    );

    await end();
  },
  'a new reply that continues after a finished one': async ({ end, send, stream }) => {
    await send('One');
    await stream(...start, ...text('t', 'First ', 'answer'));
    await end();
    await send('Two');
    await stream({ type: 'start', messageId: 'reply-4' }, ...text('t', 'Second ', 'answer'));
    await end();
  },
  'an approval that is approved': async ({ click, end, send, stream }) => {
    await send('Delete it');
    await stream(...start, ...call('delete-1', 'delete_records', { id: 1 }), approval);
    await end('tool-calls');
    await click('Approve');
    await stream(...start, result('delete-1'), ...text('t', 'Deleted ', 'it.'));
    await end();
  },
  'an approval that is denied': async ({ click, end, send, step, stream }) => {
    await send('Delete it');
    await stream(...start, ...call('delete-1', 'delete_records', { id: 1 }), approval);
    await end('tool-calls');
    await click('Deny');
    await click('Deny');
    await step();
    await send('Then stop');
    await stream({ type: 'start', messageId: 'reply-4' }, ...text('t', 'Fine, ', 'stopping.'));
    await end();
  },
  'a question answered in the thread': async ({ click, end, send, stream }) => {
    await send('Ask me');
    await stream(...start, ...call('probe-1', 'probe', { step: 2 }));
    await end('tool-calls');
    await click('Pick blue');
    await stream(...start, ...text('t', 'Blue ', 'it is.'));
    await end();
  },
  'a question skipped': async ({ click, end, send, step, stream }) => {
    await send('Ask me');
    await stream(...start, ...call('probe-1', 'probe', { step: 2 }));
    await end('tool-calls');
    await click('Skip');
    await step();
  },
  'a question in the composer’s place': async ({ click, end, send, stream }) => {
    await send('Ask me');
    await stream(...start, ...call('docked-1', 'docked', { step: 2 }));
    await end('tool-calls');
    await click('Pick blue');
    await stream(...start, ...text('t', 'Blue ', 'it is.'));
    await end();
  },
  'an edited message sent again': async ({ click, end, step, stream }) => {
    await click('Edit', 'user-2');
    await click('Cancel');
    await click('Edit', 'user-2');
    type(' a lot', screen.getByRole('textbox', { name: 'Edit message' }));
    await step(() => fireEvent.submit(document.querySelector('.fb-message-editor')!));
    await stream(...start, ...text('t', 'Any ', 'time.'));
    await end();
  },
  'another message edited while an edit streams': async ({ click, end, step, stream }) => {
    await click('Edit', 'user-1');
    await step(() => fireEvent.submit(document.querySelector('.fb-message-editor')!));
    await stream(...start, ...text('t', 'New '));
    await click('Cancel');
    await stream({ type: 'text-delta', id: 't', delta: 'plan.' });
    await end();
  },
  'a branch, then a reply in it': async ({ click, end, send, step, stream }) => {
    await click('Branch', 'reply-1');
    await step();
    await send('Go on');
    await stream(...start, ...text('t', 'Going ', 'on.'));
    await end();
  },
  'Stop in the middle of a tool call': async ({ click, end, send, step, stream }) => {
    await send('Go');
    await stream(...start, ...text('t', 'Looking'));
    await stream(...call('find-1', 'find_records', { collection: 'tasks' }).slice(0, 3));
    await click('Stop');
    await step();
    await send('Again');
    await stream({ type: 'start', messageId: 'reply-4' }, ...text('t', 'Once ', 'more.'));
    await end();
  },
  'a reply the SDK changes in place before its next update': async ({ end, send, stream }) => {
    await send('One');
    await stream(...start);
    await send('Two');
    await stream(...text('t', 'Answer'));
    await end();
  },
  'a message queued while a reply streams': async ({ end, send, stream }) => {
    await send('One');
    await stream(...start, ...text('t', 'First '));
    await send('Two');
    await stream({ type: 'text-delta', id: 't', delta: 'answer' });
    await end();
    await stream({ type: 'start', messageId: 'reply-4' }, ...text('t', 'Second ', 'answer'));
    await end();
  },
  'a stream that fails': async ({ end, send, step, stream }) => {
    await send('Go');
    await stream(...start, ...text('t', 'Look'), ...call('probe-1', 'probe', { step: 2 }));
    await step(() => turns.at(-1)!.error(new TypeError('network error')));
    await send('Again');
    await stream({ type: 'start', messageId: 'reply-4' }, ...text('t', 'Once ', 'more.'));
    await end();
  },
  'a context that changes while a reply streams': async ({ end, send, step, stream }) => {
    await send('Go');
    await stream(...start, ...text('t', 'One '));
    await step(() => setTone('loud'));
    await stream({ type: 'text-delta', id: 't', delta: 'two' });
    await step(() => setTone('calm'));
    await end();
  },
};

const chats: Record<string, Partial<ChatProps>> = {
  default: {},
  verbose: { detail: 'verbose' },
  focus: { detail: 'focus' },
  'with slots': { userMessageActions: Slot, assistantMessageActions: Slot },
  'without actions': { userMessageActions: false, assistantMessageActions: false },
  'with a message renderer': {
    renderMessage: (message) => (
      <>
        <MessageParts id={message.id} parts={message.parts} role={message.role} />
        <Slot message={message} pending={false} defaultActions={null} />
      </>
    ),
  },
};

const withoutEdit = Object.keys(scenarios).filter((name) => !/edited|branch/.test(name));

const cases = Object.entries(chats).flatMap(([name, chat]) =>
  (chat.renderMessage || chat.userMessageActions === false
    ? withoutEdit
    : Object.keys(scenarios)
  ).map((scenario) => [name, scenario] as const),
);

describe('a chat while a reply streams', { timeout: 60_000 }, () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-05T09:41:00Z') });

    vi.stubGlobal('matchMedia', () => ({
      addEventListener: vi.fn(),
      matches: true,
      removeEventListener: vi.fn(),
    }));
  });

  afterEach(() => {
    oracle.everyRow = false;
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it.each(cases)(
    'shows the same page as rendering every row on every update, %s: %s',
    async (name, scenario) => {
      const frames = await drive(scenarios[scenario], chats[name]);
      const requests = sent.mock.calls.slice();

      oracle.everyRow = true;

      const expected = await drive(scenarios[scenario], chats[name]);

      expect(frames).toEqual(expected);
      expect(requests).toEqual(sent.mock.calls);
      expect(new Set(frames).size).toBeGreaterThan(3);
    },
  );

  it.each(['default', 'verbose', 'focus'])(
    'renders no finished row, tool card or slot again per token: %s',
    async (name) => {
      await drive(
        async ({ end, send, stream }) => {
          await send('Go');
          await stream(...start, ...text('t', 'One '));

          renders.clear();

          await stream(
            { type: 'text-delta', id: 't', delta: 'two ' },
            { type: 'text-delta', id: 't', delta: 'three ' },
            { type: 'text-end', id: 't' },
            ...call('find-1', 'find_records', { collection: 'tasks' }),
            result('find-1'),
            ...text('u', 'Four ', 'five'),
          );

          expect([...renders.keys()]).toEqual(['reply-3']);

          await end();
        },
        { ...chats[name], userMessageActions: Slot, assistantMessageActions: Slot },
      );

      expect(renders.get('reply-1')).toBeGreaterThan(0);
    },
  );
});

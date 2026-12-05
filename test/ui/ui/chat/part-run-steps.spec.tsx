import { fireEvent, render, screen } from '@testing-library/react';
import type { UIMessage } from 'ai';
import { describe, expect, it, vi } from 'vitest';

import {
  ChatDetailContext,
  type ChatDetailState,
  MessageParts,
} from '../../../../packages/ui/src/chat/message-parts';
import { hasOwnRow } from '../../../../packages/ui/src/chat/part-runs';
import { TodoToolRender } from '../../../../packages/ui/src/chat/todo-tool-render';
import { LiveContext } from '../../../../packages/ui/src/chat/use-paced-text';

vi.mock('../../../../packages/ui/src/chat/provider', () => ({
  useChatProvider: () => ({
    loading: false,
    toolRenderers: [{ kind: 'read_todos', render: TodoToolRender }],
    dataRenderers: [],
  }),
}));

type Part = UIMessage['parts'][number];

const tool = (name: string, id: string, extra: Record<string, unknown> = {}): Part => ({
  type: `tool-${name}`,
  toolCallId: id,
  state: 'output-available',
  input: { query: id },
  output: 'ok',
  ...extra,
});

const text = (value: string): Part => ({ type: 'text', text: value, state: 'done' });

function view(parts: Part[], live = false) {
  const state: ChatDetailState = {
    level: 'normal',
    summaries: {},
    ownRow: hasOwnRow,
    toolLabels: { read_page: 'Read page', read_todos: 'Read todos' },
  };

  return render(
    <ChatDetailContext value={state}>
      <LiveContext value={live}>
        <MessageParts id="m1" parts={parts} role="assistant" />
      </LiveContext>
    </ChatDetailContext>,
  );
}

describe('step lines for cards not built on ToolCard', () => {
  it('opens a folded run with read_todos to a step line that opens to the task list', () => {
    view([
      text('Looking.'),
      tool('read_page', 'a'),
      tool('read_todos', 'b', {
        output: [{ content: 'Ship it', status: 'pending' }],
      }),
      text('Done.'),
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Used read page, used read todos' }));

    const [, todos] = [...document.querySelectorAll('.fb-tool-card--line')];

    expect(todos.querySelector('.fb-tool-card__title')?.textContent).toBe('Read todos');
    expect(todos.textContent).not.toContain('Ship it');

    fireEvent.click(todos.querySelector('.fb-tool-card__header')!);

    expect(todos.textContent).toContain('Ship it');
  });

  it('a run of thoughts only reads "Thought" while live and folded, never "earlier"', () => {
    const thoughts: Part[] = [
      { type: 'reasoning', text: 'One', state: 'done' },
      { type: 'reasoning', text: 'Two', state: 'done' },
      { type: 'reasoning', text: 'Three', state: 'streaming' },
    ];

    const live = view(thoughts, true);

    expect(document.querySelector('.fb-part-run__title')?.textContent).toBe('Thought');

    live.unmount();
  });
});

describe('turn clock inside runs', () => {
  it('keeps "Thought for Ns" when a lone thought becomes a run and the run folds', () => {
    const state: ChatDetailState = { level: 'normal', summaries: {}, ownRow: hasOwnRow };
    const tree = (parts: Part[], live: boolean) => (
      <ChatDetailContext value={state}>
        <LiveContext value={live}>
          <MessageParts id="m1" parts={parts} role="assistant" />
        </LiveContext>
      </ChatDetailContext>
    );

    let now = 1_000_000;
    const spy = vi.spyOn(Date, 'now').mockImplementation(() => now);
    const streaming: Part = { type: 'reasoning', text: 'Hmm', state: 'streaming' };
    const done: Part = { type: 'reasoning', text: 'Hmm', state: 'done' };

    const v = render(tree([streaming], true));
    now += 4000;
    v.rerender(tree([done], true));

    expect(document.querySelector('.fb-reasoning-part__summary')?.textContent).toBe(
      'Thought for 4s',
    );

    v.rerender(
      tree([done, tool('read_page', 'a', { state: 'input-available', output: undefined })], true),
    );

    v.rerender(tree([done, tool('read_page', 'a'), tool('read_page', 'b'), text('Answer')], false));

    fireEvent.click(screen.getByRole('button', { name: 'Used read_page ×2' }));

    expect(document.querySelector('.fb-reasoning-part__summary')?.textContent).toBe(
      'Thought for 4s',
    );

    spy.mockRestore();
  });
});

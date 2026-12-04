import type { ChatDetail } from '@frogbotai/protocol';
import { fireEvent, render, screen } from '@testing-library/react';
import type { UIMessage } from 'ai';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import {
  ChatDetailContext,
  type ChatDetailState,
  MessageParts,
} from '../../../../packages/ui/src/chat/message-parts';
import { hasOwnRow, resolveChatDetail } from '../../../../packages/ui/src/chat/part-runs';
import {
  type ToolActions,
  ToolActionsContext,
} from '../../../../packages/ui/src/chat/tool-actions';
import { LiveContext } from '../../../../packages/ui/src/chat/use-paced-text';

type Part = UIMessage['parts'][number];

function tool(name: string, id: string, extra: Record<string, unknown> = {}): Part {
  return {
    type: `tool-${name}`,
    toolCallId: id,
    state: 'output-available',
    input: { query: id },
    output: 'ok',
    ...extra,
  };
}

const text = (value: string): Part => ({ type: 'text', text: value, state: 'done' });
const thought: Part = { type: 'reasoning', text: 'Planning', state: 'done' };

const run: Part[] = [
  text('Looking.'),
  tool('read_page', 'a'),
  thought,
  tool('read_page', 'b'),
  tool('bash', 'c'),
  tool('read_page', 'd'),
  text('Done.'),
];

function renderParts({
  parts,
  level,
  live = false,
  summaries = {},
  ownRow = hasOwnRow,
  actions,
}: {
  parts: Part[];
  level?: ChatDetail;
  live?: boolean;
  summaries?: Record<string, string>;
  ownRow?: ChatDetailState['ownRow'];
  actions?: ToolActions;
}) {
  const state: ChatDetailState | undefined = level
    ? { level, summaries, ownRow, toolLabels: { read_page: 'Read page', bash: 'Run command' } }
    : undefined;

  const tree = (node: ReactNode) => (
    <ToolActionsContext value={actions}>
      <ChatDetailContext value={state}>
        <LiveContext value={live}>{node}</LiveContext>
      </ChatDetailContext>
    </ToolActionsContext>
  );

  const view = render(tree(<MessageParts id="m1" parts={parts} role="assistant" />));

  return {
    ...view,
    rerender: (next: Part[]) =>
      view.rerender(tree(<MessageParts id="m1" parts={next} role="assistant" />)),
  };
}

const cards = () =>
  [...document.querySelectorAll('[data-part="tool"]')].filter((card) => !card.closest('[hidden]'));

describe('MessageParts', () => {
  it('folds a run into one line at normal, shows every card at verbose and none at focus', () => {
    const normal = renderParts({
      parts: run,
      level: 'normal',
      summaries: { 'a+4': 'Read 3 pages, ran a command' },
    });

    expect(screen.getByRole('button', { name: 'Read 3 pages, ran a command' })).toBeTruthy();
    expect(cards()).toHaveLength(0);
    expect(screen.getByText('Looking.')).toBeTruthy();
    expect(screen.getByText('Done.')).toBeTruthy();

    normal.unmount();

    const verbose = renderParts({ parts: run, level: 'verbose' });

    expect(cards()).toHaveLength(4);
    expect(document.querySelectorAll('[data-part="reasoning"]')).toHaveLength(1);

    verbose.unmount();

    renderParts({ parts: run, level: 'focus' });

    expect(document.querySelectorAll('[data-part="run"]')).toHaveLength(0);
    expect(cards()).toHaveLength(0);
    expect(screen.getByText('Done.')).toBeTruthy();
  });

  it('opens the line to the run’s own cards', () => {
    renderParts({ parts: run, level: 'normal' });

    const line = screen.getByRole('button', { name: 'Read page ×3, Run command' });

    expect(line.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(line);

    expect(line.getAttribute('aria-expanded')).toBe('true');
    expect(cards()).toHaveLength(4);
  });

  it('shows every part without a chat provider', () => {
    renderParts({ parts: run });

    expect(cards()).toHaveLength(4);
    expect(document.querySelectorAll('[data-part="run"]')).toHaveLength(0);
  });

  it('keeps errors, denied calls and custom cards out of the line, at normal and focus', () => {
    const parts = [
      tool('read_page', 'a'),
      tool('bash', 'b', { state: 'output-error', errorText: 'exit 1', output: undefined }),
      tool('read_page', 'c'),
      tool('bash', 'd', {
        state: 'output-denied',
        approval: { id: 'x', approved: false, reason: 'No' },
      }),
      tool('write_todos', 'e'),
      tool('read_page', 'f'),
      text('Done.'),
    ];

    const ownRow = (part: Parameters<typeof hasOwnRow>[0]) =>
      hasOwnRow(part) || part.type === 'tool-write_todos';

    for (const level of ['normal', 'focus'] as const) {
      const view = renderParts({ parts, level, ownRow });
      const shown = [...cards()].map((card) => card.getAttribute('data-state'));

      expect(shown).toEqual(['output-error', 'output-denied', 'output-available']);
      expect(document.querySelectorAll('[data-part="run"]')).toHaveLength(
        level === 'normal' ? 3 : 0,
      );

      view.unmount();
    }
  });

  it('shows no phantom row for a docked approval', () => {
    const parts = [
      tool('read_page', 'a'),
      tool('bash', 'b', {
        state: 'approval-requested',
        approval: { id: 'x' },
        output: undefined,
      }),
    ];

    renderParts({
      parts,
      level: 'normal',
      actions: {
        addToolOutput: async () => {},
        pendingToolCallIds: new Set(),
        dockedToolCallIds: new Set(['b']),
      },
    });

    expect(cards()).toHaveLength(0);
    expect(document.querySelectorAll('[data-part="run"]')).toHaveLength(1);
  });

  it('streams into a live run with the last 2 steps, older ones as "N steps", keeping it open', () => {
    const live = [
      text('Looking.'),
      tool('read_page', 'a'),
      tool('read_page', 'b'),
      tool('bash', 'c'),
    ];

    const view = renderParts({ parts: live, level: 'focus', live: true });

    expect(cards()).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: '1 earlier step' }));

    expect(cards()).toHaveLength(3);

    view.rerender([
      ...live,
      tool('read_page', 'd', { state: 'input-available', output: undefined }),
    ]);

    expect(
      screen.getByRole('button', { name: 'Hide earlier steps' }).getAttribute('aria-expanded'),
    ).toBe('true');
    expect(cards()).toHaveLength(4);

    view.rerender([...live, tool('read_page', 'd'), text('Found it.')]);

    expect(document.querySelectorAll('[data-live]')).toHaveLength(0);
    expect(cards()).toHaveLength(0);
  });

  it('keeps a closed line open while the message streams more text', () => {
    const parts = [tool('read_page', 'a'), text('Partial')];
    const view = renderParts({ parts, level: 'normal', live: true });

    fireEvent.click(screen.getByRole('button', { name: 'Read page' }));
    view.rerender([tool('read_page', 'a'), text('Partial answer, longer')]);

    expect(screen.getByRole('button', { name: 'Read page' }).getAttribute('aria-expanded')).toBe(
      'true',
    );
  });

  it('folds the run like normal at focus when the message has no answer', () => {
    renderParts({ parts: [tool('read_page', 'a'), tool('bash', 'b')], level: 'focus' });

    expect(screen.getByRole('button', { name: 'Read page, Run command' })).toBeTruthy();
  });

  it('shows no line for thinking with no text, such as a redacted or empty summary', () => {
    renderParts({
      parts: [{ type: 'step-start' }, { ...thought, text: '' }, text('Hi')],
      level: 'normal',
    });

    expect(document.querySelectorAll('[data-part="run"]')).toHaveLength(0);
  });

  it('keeps one line across whitespace-only text between calls', () => {
    renderParts({
      parts: [tool('read_page', 'a'), text('\n\n'), tool('read_page', 'b'), text('Done.')],
      level: 'normal',
    });

    expect(screen.getByRole('button', { name: 'Read page ×2' })).toBeTruthy();
    expect(document.querySelectorAll('[data-part="run"]')).toHaveLength(1);
  });

  it('keeps folded steps mounted, hidden and inert, so cards keep their state', () => {
    renderParts({ parts: run, level: 'normal' });

    const all = document.querySelectorAll('[data-part="tool"]');

    expect(all).toHaveLength(4);
    expect(cards()).toHaveLength(0);
    expect(all[0].closest('[hidden]')).toBeTruthy();
  });

  it('keeps the same row when a streaming run folds, so an open run stays open', () => {
    const streaming = [tool('read_page', 'a'), tool('read_page', 'b'), tool('bash', 'c')];
    const view = renderParts({ parts: streaming, level: 'normal', live: true });

    fireEvent.click(screen.getByRole('button', { name: '1 earlier step' }));
    view.rerender([...streaming, text('Found it.')]);

    expect(
      screen
        .getByRole('button', { name: 'Read page ×2, Run command' })
        .getAttribute('aria-expanded'),
    ).toBe('true');
    expect(cards()).toHaveLength(3);
  });

  it('words at most three tools, then "and N more steps", counting distinct calls', () => {
    renderParts({
      parts: [
        tool('read_page', 'a', { input: { url: 'x' } }),
        tool('read_page', 'b', { input: { url: 'x' } }),
        tool('bash', 'c'),
        tool('search', 'd'),
        tool('fetch', 'e'),
        tool('fetch', 'f'),
        text('Done.'),
      ],
      level: 'normal',
    });

    expect(
      screen.getByRole('button', { name: 'Read page, Run command, search, and 2 more steps' }),
    ).toBeTruthy();
  });

  it('reads "Thought" for a run with only thinking', () => {
    renderParts({ parts: [thought, text('Hi')], level: 'normal' });

    expect(screen.getByRole('button', { name: 'Thought' })).toBeTruthy();
  });
});

describe('resolveChatDetail', () => {
  it('takes the person’s pick, then the agent default, then normal', () => {
    expect(resolveChatDetail({ picked: 'focus', agentDefault: 'verbose' })).toBe('focus');
    expect(resolveChatDetail({ agentDefault: 'verbose' })).toBe('verbose');
    expect(resolveChatDetail({})).toBe('normal');
  });
});

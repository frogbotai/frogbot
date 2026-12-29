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
import {
  fallbackSummary,
  hasOwnRow,
  resolveChatDetail,
} from '../../../../packages/ui/src/chat/part-runs';
import {
  type ToolActions,
  ToolActionsContext,
} from '../../../../packages/ui/src/chat/tool-actions';
import type { ToolPartValue } from '../../../../packages/ui/src/chat/tool-registry';
import { LiveContext } from '../../../../packages/ui/src/chat/use-paced-text';
import { WaitingDecisionsContext } from '../../../../packages/ui/src/chat/waiting-decisions';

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

const runs = () =>
  [...document.querySelectorAll('[data-part="run"]')].filter((run) => !run.closest('[hidden]'));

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

    expect(runs()).toHaveLength(0);
    expect(cards()).toHaveLength(0);
    expect(screen.getByText('Done.')).toBeTruthy();
  });

  it('opens the line to the run’s own cards', () => {
    renderParts({ parts: run, level: 'normal' });

    const line = screen.getByRole('button', { name: 'Used read page ×3, used run command' });

    expect(line.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(line);

    expect(line.getAttribute('aria-expanded')).toBe('true');
    expect(cards()).toHaveLength(4);
  });

  it('opens the line to one line per step', () => {
    renderParts({ parts: run, level: 'normal' });

    const toggle = screen.getByRole('button', { name: 'Used read page ×3, used run command' });

    fireEvent.click(toggle);

    const steps = cards();

    expect(steps).toHaveLength(4);
    expect(steps.every((card) => card.classList.contains('fb-tool-card--line'))).toBe(true);
    expect(
      steps.map((card) =>
        card.querySelector('.fb-tool-card__header')?.getAttribute('aria-expanded'),
      ),
    ).toEqual(['false', 'false', 'false', 'false']);
    expect(steps[0].querySelector('.fb-tool-card__title')?.textContent).toBe('read_page');
  });

  it('opens a step line to its own card', () => {
    renderParts({ parts: run, level: 'normal' });

    fireEvent.click(screen.getByRole('button', { name: 'Used read page ×3, used run command' }));

    const [first] = cards();
    const header = first.querySelector<HTMLButtonElement>('button.fb-tool-card__header')!;

    expect(header.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(header);

    expect(header.getAttribute('aria-expanded')).toBe('true');
    expect(first.querySelector('.fb-tool-card__body')?.textContent).toContain('ok');
  });

  it('keeps full cards at verbose and outside runs', () => {
    renderParts({ parts: run, level: 'verbose' });

    expect(cards().some((card) => card.classList.contains('fb-tool-card--line'))).toBe(false);
  });

  it('shows every part without a chat provider', () => {
    renderParts({ parts: run });

    expect(cards()).toHaveLength(4);
    expect(runs()).toHaveLength(0);
  });

  it('keeps a failed command visible even when focus hides successful steps', () => {
    const parts = [
      tool('bash', 'a', { output: { exit: 0 } }),
      tool('bash', 'b', { output: { exit: 1 } }),
      text('Done.'),
    ];

    renderParts({ parts, level: 'focus' });

    expect(cards()).toHaveLength(1);
    expect(runs()).toHaveLength(0);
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
      expect(runs()).toHaveLength(level === 'normal' ? 3 : 0);

      view.unmount();
    }
  });

  it('shows a reloaded stopped call as its own Stopped row at every level, never Failed', () => {
    const interrupted = {
      state: 'output-error',
      output: undefined,
      errorText: 'Interrupted before the tool call completed.',
      toolMetadata: { interrupted: true },
    };

    const parts = [
      tool('read_page', 'a'),
      tool('bash', 'b', interrupted),
      tool('bash', 'c', interrupted),
      text('Done.'),
    ];

    for (const level of ['verbose', 'normal', 'focus'] as const) {
      const view = renderParts({ parts, level });
      const stopped = cards().filter((card) => card.getAttribute('data-status') === 'stopped');

      expect(
        stopped.map((card) => card.querySelector('.fb-tool-card__title')?.textContent),
      ).toEqual(['Stopped: bash', 'Stopped: bash']);
      expect(screen.queryByText(/Failed/)).toBeNull();

      view.unmount();
    }
  });

  it('shows a waiting approval as its own card, marked as the waiting decision', () => {
    const parts = [
      tool('read_page', 'a'),
      tool('bash', 'b', {
        state: 'approval-requested',
        approval: { id: 'x' },
        output: undefined,
      }),
    ];

    render(
      <WaitingDecisionsContext value={{ inline: new Set(['b']), docked: new Set() }}>
        <ToolActionsContext
          value={{ addToolOutput: async () => {}, pendingToolCallIds: new Set() }}
        >
          <ChatDetailContext
            value={{
              level: 'normal',
              summaries: {},
              ownRow: (part) => hasOwnRow(part) || part.toolCallId === 'b',
            }}
          >
            <MessageParts id="m1" parts={parts} role="assistant" />
          </ChatDetailContext>
        </ToolActionsContext>
      </WaitingDecisionsContext>,
    );

    expect(cards()).toHaveLength(1);
    expect(cards()[0]?.closest('[data-waiting-tool-call]')?.getAttribute('tabindex')).toBe('-1');
    expect(document.querySelectorAll('[data-waiting-tool-call]')).toHaveLength(1);
  });

  it('streams into a live run with the last 2 steps, older ones behind its worded line, keeping it open', () => {
    const live = [
      text('Looking.'),
      tool('read_page', 'a'),
      tool('read_page', 'b'),
      tool('bash', 'c'),
    ];

    const view = renderParts({ parts: live, level: 'focus', live: true });

    expect(cards()).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Used read page ×2, used run command' }));

    expect(cards()).toHaveLength(3);

    view.rerender([
      ...live,
      tool('read_page', 'd', { state: 'input-available', output: undefined }),
    ]);

    expect(
      screen
        .getByRole('button', { name: 'Used read page ×3, used run command' })
        .getAttribute('aria-expanded'),
    ).toBe('true');
    expect(cards()).toHaveLength(4);

    view.rerender([...live, tool('read_page', 'd'), text('Found it.')]);

    expect(document.querySelectorAll('[data-live]')).toHaveLength(0);
    expect(cards()).toHaveLength(0);
  });

  it('words the live line at every step while it streams, never "earlier steps"', () => {
    const lines: string[] = [];
    const line = () => document.querySelector('.fb-part-run__title')?.textContent ?? '';

    const steps: { parts: Part[]; summaries: Record<string, string> }[] = [
      {
        parts: [
          thought,
          tool('read_page', 'a'),
          tool('read_page', 'b', { state: 'input-available', output: undefined }),
        ],
        summaries: {},
      },
      {
        parts: [
          tool('read_page', 'a'),
          tool('read_page', 'b'),
          tool('bash', 'c', { state: 'input-available', output: undefined }),
        ],
        summaries: { 'a+2': 'Read 2 pages' },
      },
      {
        parts: [
          tool('read_page', 'a'),
          tool('read_page', 'b'),
          tool('bash', 'c'),
          tool('read_page', 'd', { state: 'input-available', output: undefined }),
        ],
        summaries: { 'a+2': 'Read 2 pages', 'a+3': 'Read 2 pages, ran a command' },
      },
    ];

    for (const { parts, summaries } of steps) {
      const view = renderParts({ parts, level: 'normal', live: true, summaries });

      lines.push(line());
      view.unmount();
    }

    expect(lines.every((value) => value !== '' && !/earlier/i.test(value))).toBe(true);
    expect(lines).toEqual(['Used read page ×2', 'Read 2 pages', 'Read 2 pages, ran a command']);
  });

  it('keeps a closed line open while the message streams more text', () => {
    const parts = [tool('read_page', 'a'), text('Partial')];
    const view = renderParts({ parts, level: 'normal', live: true });

    fireEvent.click(screen.getByRole('button', { name: 'Used read page' }));
    view.rerender([tool('read_page', 'a'), text('Partial answer, longer')]);

    expect(
      screen.getByRole('button', { name: 'Used read page' }).getAttribute('aria-expanded'),
    ).toBe('true');
  });

  it('folds the run like normal at focus when the message has no answer', () => {
    renderParts({ parts: [tool('read_page', 'a'), tool('bash', 'b')], level: 'focus' });

    expect(screen.getByRole('button', { name: 'Used read page, used run command' })).toBeTruthy();
  });

  it('folds the run like normal at focus when the only thing outside it is a failed call', () => {
    renderParts({
      parts: [
        tool('read_page', 'a'),
        tool('bash', 'b'),
        tool('bash', 'c', { state: 'output-error', errorText: 'stopped', output: undefined }),
      ],
      level: 'focus',
    });

    expect(runs()).toHaveLength(1);
  });

  it('keeps a run hidden at focus mounted, so it opens unchanged at normal', () => {
    renderParts({ parts: run, level: 'focus' });

    const hidden = document.querySelector('[data-part="run"]');

    expect(hidden?.hasAttribute('hidden')).toBe(true);
    expect(hidden?.querySelectorAll('[data-part="tool"]')).toHaveLength(4);
  });

  it('words a streaming run with its summary once the server sends it', () => {
    const streaming = [tool('read_page', 'a'), tool('read_page', 'b'), tool('bash', 'c')];

    renderParts({
      parts: streaming,
      level: 'normal',
      live: true,
      summaries: { 'a+3': 'Read 2 pages, ran a command' },
    });

    expect(screen.getByRole('button', { name: 'Read 2 pages, ran a command' })).toBeTruthy();
  });

  it('puts the whole line in a tooltip', () => {
    renderParts({
      parts: run,
      level: 'normal',
      summaries: { 'a+4': 'Read 3 pages, ran a command' },
    });

    expect(screen.getByTitle('Read 3 pages, ran a command')).toBeTruthy();
  });

  it('shows no line for thinking with no text, such as a redacted or empty summary', () => {
    renderParts({
      parts: [{ type: 'step-start' }, { ...thought, text: '' }, text('Hi')],
      level: 'normal',
    });

    expect(runs()).toHaveLength(0);
  });

  it('keeps one line across whitespace-only text between calls', () => {
    renderParts({
      parts: [tool('read_page', 'a'), text('\n\n'), tool('read_page', 'b'), text('Done.')],
      level: 'normal',
    });

    expect(screen.getByRole('button', { name: 'Used read page ×2' })).toBeTruthy();
    expect(runs()).toHaveLength(1);
  });

  it('keeps one line across a provider custom part between calls', () => {
    renderParts({
      parts: [
        { type: 'custom', kind: 'anthropic.message_start' },
        tool('read_page', 'a'),
        { type: 'custom', kind: 'anthropic.message_start' },
        tool('read_page', 'b'),
        text('Done.'),
      ],
      level: 'normal',
    });

    expect(screen.getByRole('button', { name: 'Used read page ×2' })).toBeTruthy();
    expect(runs()).toHaveLength(1);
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

    fireEvent.click(screen.getByRole('button', { name: 'Used read page ×2, used run command' }));
    view.rerender([...streaming, text('Found it.')]);

    expect(
      screen
        .getByRole('button', { name: 'Used read page ×2, used run command' })
        .getAttribute('aria-expanded'),
    ).toBe('true');
    expect(cards()).toHaveLength(3);
  });

  it('words at most three tools in the order they first ran, then "and N more steps", counting distinct calls', () => {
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
      screen.getByRole('button', {
        name: 'Used read page, used run command, used search, and 2 more steps',
      }),
    ).toBeTruthy();
  });

  it('shows a lone thought as its own line, not folded inside a run', () => {
    const { container } = renderParts({ parts: [thought, text('Hi')], level: 'normal' });

    expect(screen.queryByRole('button', { name: 'Thought' })).toBeNull();

    const reasoning = container.querySelector('[data-part="reasoning"]');

    expect(reasoning?.closest('[hidden]')).toBeNull();
    expect(reasoning?.textContent).toContain('Thought');
  });

  it('hides a lone thought at focus when the message has an answer, keeping it mounted', () => {
    const { container } = renderParts({ parts: [thought, text('Hi')], level: 'focus' });

    expect(container.querySelector('[data-part="reasoning"]')?.closest('[hidden]')).not.toBeNull();
  });

  it('keeps a lone thought mounted when a tool call joins its run', () => {
    const streaming: Part = { type: 'reasoning', text: 'Planning', state: 'done' };
    const { container, rerender } = renderParts({
      parts: [streaming],
      level: 'normal',
      live: true,
    });

    const before = container.querySelector('[data-part="reasoning"]');

    rerender([streaming, tool('read_page', 'a'), text('Done.')]);

    expect(container.querySelector('[data-part="reasoning"]')).toBe(before);
  });

  it('folds several thoughts with no tool calls into one "Thought" line', () => {
    renderParts({ parts: [thought, { ...thought, text: 'More' }, text('Hi')], level: 'normal' });

    expect(screen.getByRole('button', { name: 'Thought' })).toBeTruthy();
  });
});

describe('fallbackSummary', () => {
  it('lowercases a sentence-case label after "used" and keeps acronyms and brand casing', () => {
    expect(
      fallbackSummary({
        calls: [
          tool('list_tickets', 'a'),
          tool('list_tickets', 'b'),
          tool('mcp', 'c'),
          tool('github', 'd'),
        ] as ToolPartValue[],
        toolLabels: { list_tickets: 'List open tickets', mcp: 'MCP call', github: 'GitHub search' },
      }),
    ).toBe('Used list open tickets ×2, used MCP call, used GitHub search');
  });
});

describe('resolveChatDetail', () => {
  it('takes the saved pick, then the Chat prop, then the provider prop, then the agent default, then normal', () => {
    expect(
      resolveChatDetail({
        saved: 'verbose',
        detail: 'focus',
        providerDetail: 'normal',
        agentDefault: 'focus',
      }),
    ).toBe('verbose');
    expect(
      resolveChatDetail({ detail: 'focus', providerDetail: 'normal', agentDefault: 'verbose' }),
    ).toBe('focus');
    expect(resolveChatDetail({ providerDetail: 'normal', agentDefault: 'verbose' })).toBe('normal');
    expect(resolveChatDetail({ agentDefault: 'verbose' })).toBe('verbose');
    expect(resolveChatDetail({})).toBe('normal');
  });
});

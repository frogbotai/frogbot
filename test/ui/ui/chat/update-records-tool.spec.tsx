import { act, fireEvent, render, screen } from '@testing-library/react';
import type { UIMessage } from 'ai';
import { describe, expect, it, vi } from 'vitest';

import type { UndoChangeOutcome } from '../../../../packages/ui/src/chat/adapter';
import { markChangeUndone } from '../../../../packages/ui/src/chat/record-changes';
import {
  type ToolActions,
  ToolActionsContext,
  UpdateRecordsToolRender,
} from '../../../../packages/ui/src/exports/chat-tools';

const closeDate = {
  id: 'c-date',
  collection: 'deals',
  recordId: 1,
  field: 'closeDate',
  label: 'Close date',
  old: '2026-12-16T12:00:00.000Z',
  new: '2026-12-18T12:00:00.000Z',
  state: 'undoable',
  signature: 'x',
};

const stage = {
  id: 'c-stage',
  collection: 'deals',
  recordId: 1,
  field: 'stage',
  label: 'Stage',
  old: 'qualified',
  new: 'proposal',
  oldLabel: 'Qualified',
  newLabel: 'Proposal',
  state: 'undoable',
  signature: 'y',
};

const day = (iso: string) => {
  const date = new Date(iso);
  const year = date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' as const };

  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...year });
};

function call(
  changes: unknown[] | undefined,
  data: Record<string, unknown> = {},
  fixed?: unknown[],
) {
  return {
    type: 'dynamic-tool' as const,
    toolName: 'update_records',
    toolCallId: 'call-1',
    state: 'output-available' as const,
    input: { collection: 'deals', id: 1, data },
    output: {
      docs: [{ id: 1 }],
      errors: [],
      ...(changes ? { changes } : {}),
      ...(fixed ? { fixed } : {}),
    },
  };
}

function actions(overrides: Partial<ToolActions> = {}): ToolActions {
  return {
    addToolOutput: vi.fn(),
    pendingToolCallIds: new Set(),
    toolLabels: { update_records: 'Update records' },
    ...overrides,
  };
}

function draw(changes: unknown[] | undefined, value: ToolActions = actions()) {
  const view = render(
    <ToolActionsContext value={value}>
      <UpdateRecordsToolRender part={call(changes)} />
    </ToolActionsContext>,
  );

  return {
    ...view,
    redraw: (next: unknown[]) =>
      view.rerender(
        <ToolActionsContext value={value}>
          <UpdateRecordsToolRender part={call(next)} />
        </ToolActionsContext>,
      ),
  };
}

async function click(element: HTMLElement) {
  fireEvent.click(element);
  await Promise.resolve();
}

function deferred() {
  let resolve!: (outcome: UndoChangeOutcome) => void;
  const promise = new Promise<UndoChangeOutcome>((res) => {
    resolve = res;
  });

  return { promise, resolve };
}

describe('UpdateRecordsToolRender', () => {
  it('draws one open row per changed field with its labels and an Undo named for the field', () => {
    draw([closeDate, stage], actions({ undoChange: vi.fn() }));

    expect(screen.getByText('Update records')).toBeTruthy();
    expect(screen.getByText('2 fields changed')).toBeTruthy();
    expect(screen.getByText('Close date')).toBeTruthy();
    expect(screen.getByText(day(closeDate.old))).toBeTruthy();
    expect(screen.getByText(day(closeDate.new))).toBeTruthy();
    expect(screen.getByText('Qualified')).toBeTruthy();
    expect(screen.getByText('Proposal')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Undo Close date' }).textContent).toBe('Undo');
    expect(screen.getByRole('button', { name: 'Undo Stage' })).toBeTruthy();
  });

  it('draws the default card for a call without changes, such as a bulk edit', () => {
    draw(undefined);

    expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
    expect(document.querySelector('.fb-record-changes')).toBeNull();
    expect(screen.getByText('Update records')).toBeTruthy();
  });

  it('shows Undone only once the server confirms, in the button’s place, and keeps the other row', async () => {
    const pending = deferred();
    const undoChange = vi.fn(() => pending.promise);
    const view = draw([closeDate, stage], actions({ undoChange }));

    fireEvent.click(screen.getByRole('button', { name: 'Undo Close date' }));

    expect(undoChange).toHaveBeenCalledWith('call-1', 'c-date');
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Undo Close date' }).disabled,
    ).toBe(true);
    expect(screen.queryByText('✓ Undone')).toBeNull();

    await act(() => {
      pending.resolve({ status: 'undone' });

      return pending.promise.then(() => undefined);
    });

    view.redraw([{ ...closeDate, state: 'undone' }, stage]);

    expect(screen.queryByRole('button', { name: 'Undo Close date' })).toBeNull();
    expect(screen.getByText('✓ Undone')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Undo Stage' })).toBeTruthy();
  });

  it('moves focus to Undone once the saved call shows it', async () => {
    const view = draw(
      [closeDate],
      actions({ undoChange: vi.fn(() => Promise.resolve({ status: 'undone' as const })) }),
    );

    const button = screen.getByRole('button', { name: 'Undo Close date' });

    button.focus();
    await act(() => click(button));

    expect(button.hasAttribute('disabled')).toBe(true);
    expect(screen.queryByText('✓ Undone')).toBeNull();

    view.redraw([{ ...closeDate, state: 'undone' }]);

    expect(document.activeElement?.textContent).toBe('✓ Undone');
  });

  it('draws a saved Undone row after a reload, with no Undo', () => {
    draw([{ ...closeDate, state: 'undone' }], actions({ undoChange: vi.fn() }));

    expect(screen.getByText('✓ Undone')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
  });

  it('says a value edited since was left alone, with what it holds now', async () => {
    const current = '2026-12-21T12:00:00.000Z';
    const undoChange = vi.fn(() =>
      Promise.resolve({
        status: 'conflict' as const,
        reason: 'changed' as const,
        current,
      }),
    );

    draw([closeDate], actions({ undoChange }));
    await act(() => click(screen.getByRole('button', { name: 'Undo Close date' })));

    expect(screen.getByText('Changed since')).toBeTruthy();
    expect(screen.getByText(`Now ${day(current)}. Left as it is.`)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
    expect(screen.queryByText('✓ Undone')).toBeNull();
  });

  it.each([
    [
      { status: 'conflict', reason: 'deleted' },
      'Changed since',
      'The record was deleted. Nothing was changed.',
    ],
    [{ status: 'unavailable' }, 'Not available', 'This change is no longer available.'],
  ] as const)('explains %o', async (outcome, state, note) => {
    draw([closeDate], actions({ undoChange: vi.fn(() => Promise.resolve(outcome)) }));
    await act(() => click(screen.getByRole('button', { name: 'Undo Close date' })));

    expect(screen.getByText(state)).toBeTruthy();
    expect(screen.getByText(note)).toBeTruthy();
  });

  it('keeps Undo and shows the error when the server refuses the write', async () => {
    const undoChange = vi.fn(() =>
      Promise.reject(new Error("'closeDate' didn't save its earlier value.")),
    );

    draw([closeDate], actions({ undoChange }));
    await act(() => click(screen.getByRole('button', { name: 'Undo Close date' })));

    expect(screen.getByText("'closeDate' didn't save its earlier value.")).toBeTruthy();
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Undo Close date' }).disabled,
    ).toBe(false);
    expect(screen.queryByText('✓ Undone')).toBeNull();
  });

  it('moves focus to the row’s state when the button it was on goes away', async () => {
    draw(
      [closeDate],
      actions({ undoChange: vi.fn(() => Promise.resolve({ status: 'unavailable' as const })) }),
    );

    const button = screen.getByRole('button', { name: 'Undo Close date' });

    button.focus();
    await act(() => click(button));

    expect(document.activeElement?.textContent).toBe('Not available');
  });

  it('waits while the turn runs, and offers no Undo where the chat can’t undo', () => {
    const { unmount } = draw([closeDate], actions({ undoChange: vi.fn(), running: true }));

    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Undo Close date' }).disabled,
    ).toBe(true);

    unmount();

    draw([closeDate]);

    expect(screen.getByText('Close date')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
  });

  it('leaves out a field the call sent with the value it already had', () => {
    render(
      <ToolActionsContext value={actions({ undoChange: vi.fn() })}>
        <UpdateRecordsToolRender
          part={call([stage], { stage: 'proposal', closeDate: '2026-12-16T12:00:00.000Z' })}
        />
      </ToolActionsContext>,
    );

    expect(screen.queryByText("Can't undo")).toBeNull();
    expect(screen.getByText('1 field changed')).toBeTruthy();
  });

  it('shows a field the server can’t undo, with no Undo', () => {
    render(
      <ToolActionsContext value={actions({ undoChange: vi.fn() })}>
        <UpdateRecordsToolRender
          part={call([stage], { stage: 'proposal', owner: 7 }, [{ field: 'owner' }])}
        />
      </ToolActionsContext>,
    );

    expect(screen.getByText('2 fields changed')).toBeTruthy();
    expect(screen.getByText('Owner')).toBeTruthy();
    expect(screen.getByText("Can't undo")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Undo Owner' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Undo Stage' })).toBeTruthy();
  });

  it('names a changed option by its label in the conflict line', async () => {
    const undoChange = vi.fn(() =>
      Promise.resolve({
        status: 'conflict' as const,
        reason: 'changed' as const,
        current: 'won',
        currentLabel: 'Won',
      }),
    );

    draw([stage], actions({ undoChange }));
    await act(() => click(screen.getByRole('button', { name: 'Undo Stage' })));

    expect(screen.getByText('Now Won. Left as it is.')).toBeTruthy();
  });

  it('names a field saved without a label from its name', () => {
    draw([{ ...closeDate, label: undefined }]);

    expect(screen.getByText('Close date')).toBeTruthy();
  });
});

describe('markChangeUndone', () => {
  it('marks only that change of that call', () => {
    const messages: UIMessage[] = [
      { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Move it' }] },
      { id: 'm2', role: 'assistant', parts: [call([closeDate, stage])] },
    ];

    const [user, reply] = markChangeUndone(messages, 'call-1', 'c-date');
    const output = (reply.parts[0] as { output: { changes: { state: string }[] } }).output;

    expect(user).toBe(messages[0]);
    expect(output.changes.map(({ state }) => state)).toEqual(['undone', 'undoable']);
  });
});

'use client';

import { getToolName } from 'ai';
import { use, useLayoutEffect, useRef, useState } from 'react';

import type { UndoChangeOutcome } from './adapter.js';
import {
  fieldLabel,
  type FixedFieldRow,
  fixedFields,
  formatValue,
  type RecordChangeRow,
  recordChanges,
} from './record-changes.js';
import { useToolActions } from './tool-actions.js';
import {
  ToolCard,
  ToolCardLineContext,
  toolCardStatus,
  useToolApprovalFooter,
} from './tool-card.js';
import { GenericToolPart } from './tool-part.js';
import type { ToolRendererProps } from './tool-registry.js';

type RowState =
  | { kind: 'idle' }
  | { kind: 'pending' }
  | { kind: 'confirmed' }
  | { kind: 'outcome'; outcome: Exclude<UndoChangeOutcome, { status: 'undone' }> }
  | { kind: 'error'; message: string };

function conflictNote(outcome: Extract<UndoChangeOutcome, { status: 'conflict' }>) {
  if (outcome.reason === 'changed') {
    return `Now ${formatValue(outcome.current, outcome.currentLabel)}. Left as it is.`;
  }

  if (outcome.reason === 'deleted') return 'The record was deleted. Nothing was changed.';

  return "You can't read this field any more. Left as it is.";
}

function errorMessage(error: unknown) {
  return error instanceof Error && error.message ? error.message : "Undo didn't go through.";
}

function ChangeRow({ change, toolCallId }: { change: RecordChangeRow; toolCallId: string }) {
  const actions = useToolActions();
  const [state, setState] = useState<RowState>({ kind: 'idle' });
  const status = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  const label = fieldLabel(change);
  const undoChange = actions?.undoChange;

  const settled = change.state === 'undone' || state.kind === 'outcome';

  useLayoutEffect(() => {
    if (!refocus.current || !(settled || state.kind === 'error')) return;

    refocus.current = false;
    (settled ? status.current : button.current)?.focus();
  });

  const undo = async () => {
    if (!undoChange) return;

    const focused = document.activeElement === button.current;
    const keepFocus = () => {
      refocus.current = focused || document.activeElement === document.body;
    };

    setState({ kind: 'pending' });

    try {
      const outcome = await undoChange(toolCallId, change.id);

      keepFocus();
      setState(outcome.status === 'undone' ? { kind: 'confirmed' } : { kind: 'outcome', outcome });
    } catch (error) {
      keepFocus();
      setState({ kind: 'error', message: errorMessage(error) });
    }
  };

  const action =
    change.state === 'undone' ? (
      <span
        ref={status}
        tabIndex={-1}
        className="fb-record-changes__state fb-record-changes__state--undone"
      >
        ✓ Undone
      </span>
    ) : state.kind === 'outcome' ? (
      <span
        ref={status}
        tabIndex={-1}
        className={`fb-record-changes__state fb-record-changes__state--${state.outcome.status}`}
      >
        {state.outcome.status === 'conflict' ? 'Changed since' : 'Not available'}
      </span>
    ) : undoChange ? (
      <button
        ref={button}
        type="button"
        className="fb-record-changes__undo fb-slide-up-1"
        aria-label={`Undo ${label}`}
        aria-busy={state.kind === 'pending' || undefined}
        disabled={state.kind === 'pending' || state.kind === 'confirmed' || actions?.running}
        title={actions?.running ? 'Undo is available when the agent finishes.' : undefined}
        onClick={() => void undo()}
      >
        Undo
      </button>
    ) : null;

  const note =
    change.state === 'undone'
      ? undefined
      : state.kind === 'outcome'
        ? state.outcome.status === 'conflict'
          ? conflictNote(state.outcome)
          : 'This change is no longer available.'
        : state.kind === 'error'
          ? state.message
          : undefined;

  return (
    <li className="fb-record-changes__row" data-change-state={change.state}>
      <span className="fb-record-changes__field">{label}</span>
      <span className="fb-record-changes__value">
        <del className="fb-record-changes__old">{formatValue(change.old, change.oldLabel)}</del>
        <span aria-hidden> → </span>
        <span className="fb-record-changes__sr-only"> changed to </span>
        <ins className="fb-record-changes__new">{formatValue(change.new, change.newLabel)}</ins>
      </span>
      <span className="fb-record-changes__action">{action}</span>
      <span
        className={`fb-record-changes__note${state.kind === 'error' ? ' fb-record-changes__note--error' : ''}`}
        aria-live="polite"
      >
        {note}
      </span>
    </li>
  );
}

function FixedRow({ row }: { row: FixedFieldRow }) {
  return (
    <li className="fb-record-changes__row" data-change-state="fixed">
      <span className="fb-record-changes__field">{fieldLabel(row)}</span>
      <span className="fb-record-changes__value">{formatValue(row.value)}</span>
      <span className="fb-record-changes__action">
        <span className="fb-record-changes__state">Can't undo</span>
      </span>
      <span className="fb-record-changes__note">
        This kind of field can't be undone from the chat.
      </span>
    </li>
  );
}

/**
 * The `update_records` card. A call that saved undoable `changes` shows one row per field, with
 * Undo beside the new value. "✓ Undone" takes the button's place only once the server confirms,
 * and stays after a reload because the saved call holds it. A field edited since is left alone,
 * and its row says why. A field the call sent that can't be undone, such as a relationship, shows
 * without Undo. Any other call draws the default card.
 */
export function UpdateRecordsToolRender({ part }: ToolRendererProps) {
  const actions = useToolActions();
  const footer = useToolApprovalFooter(part);
  const line = use(ToolCardLineContext);
  const changes = recordChanges(part);
  const fixed = fixedFields(part, changes);
  const count = changes.length + fixed.length;
  const name = getToolName(part);

  if (changes.length === 0) return <GenericToolPart name={name} part={part} />;

  return (
    <ToolCard
      data-part="tool"
      data-state={part.state}
      icon="wrench"
      status={toolCardStatus(part, actions?.aborted)}
      title={actions?.toolLabels?.[name] ?? name}
      subtitle={count === 1 ? '1 field changed' : `${count} fields changed`}
      footer={footer}
      defaultOpen={!line}
    >
      <ul className="fb-record-changes">
        {changes.map((change) => (
          <ChangeRow key={change.id} change={change} toolCallId={part.toolCallId} />
        ))}
        {fixed.map((row) => (
          <FixedRow key={row.field} row={row} />
        ))}
      </ul>
    </ToolCard>
  );
}

import { isToolUIPart, type UIMessage } from 'ai';

import type { ToolPartValue } from './tool-registry.js';

/** One field an `update_records` call changed, as its saved output holds it. */
export type RecordChangeRow = {
  id: string;
  field: string;
  label?: string;
  old: unknown;
  new: unknown;
  oldLabel?: string;
  newLabel?: string;
  state: 'undoable' | 'undone';
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalText(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function rowOf(change: unknown): RecordChangeRow[] {
  if (!isRecord(change) || typeof change.id !== 'string' || typeof change.field !== 'string') {
    return [];
  }

  const label = optionalText(change.label);
  const oldLabel = optionalText(change.oldLabel);
  const newLabel = optionalText(change.newLabel);

  return [
    {
      id: change.id,
      field: change.field,
      old: change.old,
      new: change.new,
      state: change.state === 'undone' ? 'undone' : 'undoable',
      ...(label ? { label } : {}),
      ...(oldLabel ? { oldLabel } : {}),
      ...(newLabel ? { newLabel } : {}),
    },
  ];
}

/** The changes a finished `update_records` call saved, or none for a bulk or published edit. */
export function recordChanges(part: ToolPartValue): RecordChangeRow[] {
  if (part.state !== 'output-available' || !isRecord(part.output)) return [];

  const { changes } = part.output;

  return Array.isArray(changes) ? changes.flatMap(rowOf) : [];
}

/** The messages with one change of one call marked `undone`, as the server saved it. */
export function markChangeUndone(
  messages: UIMessage[],
  toolCallId: string,
  changeId: string,
): UIMessage[] {
  return messages.map((message) => {
    const parts = message.parts.map((part) => {
      if (!isToolUIPart(part) || part.toolCallId !== toolCallId) return part;
      if (part.state !== 'output-available' || !isRecord(part.output)) return part;

      const { changes } = part.output;

      if (!Array.isArray(changes)) return part;

      return {
        ...part,
        output: {
          ...part.output,
          changes: changes.map((change: unknown) =>
            isRecord(change) && change.id === changeId ? { ...change, state: 'undone' } : change,
          ),
        },
      };
    });

    return parts.some((part, index) => part !== message.parts[index])
      ? { ...message, parts }
      : message;
  });
}

/** A field the call changed that Undo can't set back, such as a relationship: shown, never undone. */
export type FixedFieldRow = { field: string; label?: string; value: unknown };

/** The fields a call with `changes` also changed, which the server says it can't undo. */
export function fixedFields(part: ToolPartValue): FixedFieldRow[] {
  if (part.state !== 'output-available' || !isRecord(part.output)) return [];

  const { fixed } = part.output;
  const data = isRecord(part.input) && isRecord(part.input.data) ? part.input.data : {};

  if (!Array.isArray(fixed)) return [];

  return fixed.flatMap((entry: unknown) => {
    if (!isRecord(entry) || typeof entry.field !== 'string') return [];

    const label = optionalText(entry.label);

    return [{ field: entry.field, value: data[entry.field], ...(label ? { label } : {}) }];
  });
}

/** The id of the message that holds a tool call. */
export function messageOfCall(messages: UIMessage[], toolCallId: string): string | undefined {
  return messages.find(({ parts }) =>
    parts.some((part) => isToolUIPart(part) && part.toolCallId === toolCallId),
  )?.id;
}

const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/** A field's name as words, for a change saved without its label: `closeDate` reads "Close date". */
export function fieldLabel(change: Pick<RecordChangeRow, 'field' | 'label'>): string {
  if (change.label) return change.label;

  const words = change.field
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .split(/[\s_-]+/)
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A saved value as the row shows it: dates in the person's locale, empty values as "Empty". */
export function formatValue(value: unknown, label?: string, locale?: string): string {
  if (label) return label;
  if (value === null || value === undefined || value === '') return 'Empty';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return value.toLocaleString(locale);

  if (typeof value === 'string' && DATE_TIME.test(value)) {
    const date = new Date(value);

    if (!Number.isNaN(date.getTime())) {
      const thisYear = date.getFullYear() === new Date().getFullYear();

      return date.toLocaleDateString(locale, {
        month: 'short',
        day: 'numeric',
        ...(thisYear ? {} : { year: 'numeric' }),
      });
    }
  }

  if (typeof value === 'string') return value;

  return Array.isArray(value) || isRecord(value) ? 'Changed' : String(value);
}

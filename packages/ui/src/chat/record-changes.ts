'use client';

import { createContext } from 'react';

/** One field of a changed record, as core stores it. A value is `null` when empty. */
export type RecordChangeField = {
  path: string;
  label: string;
  before?: string | null;
  after?: string | null;
  /** The viewer may no longer read this field. */
  denied?: true;
};

/** What one tool call did to one record: a `data-record-change` part's data. */
export type RecordChange = {
  toolCallId: string;
  collection: string;
  id: number | string;
  title: string;
  status: 'saved' | 'draft' | 'unchanged' | 'failed';
  message?: string;
  /** The viewer may no longer read this record. */
  unavailable?: true;
  fields: RecordChangeField[];
};

const STATUSES = new Set(['saved', 'draft', 'unchanged', 'failed']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValue(value: unknown): boolean {
  return value === undefined || value === null || typeof value === 'string';
}

function isField(value: unknown): value is RecordChangeField {
  return (
    isRecord(value) &&
    typeof value.path === 'string' &&
    typeof value.label === 'string' &&
    isValue(value.before) &&
    isValue(value.after)
  );
}

function isRecordChange(value: unknown): value is RecordChange {
  return (
    isRecord(value) &&
    typeof value.toolCallId === 'string' &&
    typeof value.collection === 'string' &&
    (typeof value.id === 'string' || typeof value.id === 'number') &&
    typeof value.title === 'string' &&
    typeof value.status === 'string' &&
    STATUSES.has(value.status) &&
    (value.message === undefined || typeof value.message === 'string') &&
    Array.isArray(value.fields) &&
    value.fields.every(isField)
  );
}

/** A message's `data-record-change` parts by the tool call that made them, in message order. */
export function recordChangesOf(
  parts: readonly { type: string; data?: unknown }[],
): ReadonlyMap<string, readonly RecordChange[]> {
  const changes = new Map<string, RecordChange[]>();

  for (const part of parts) {
    if (part.type !== 'data-record-change' || !isRecordChange(part.data)) continue;

    const { toolCallId } = part.data;

    changes.set(toolCallId, [...(changes.get(toolCallId) ?? []), part.data]);
  }

  return changes;
}

/** The record changes of the message being rendered, so a tool call's card can show its own. */
export const RecordChangesContext = createContext<
  ReadonlyMap<string, readonly RecordChange[]> | undefined
>(undefined);

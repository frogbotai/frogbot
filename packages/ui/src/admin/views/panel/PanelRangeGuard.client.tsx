'use client';

import { useField, useFormModified } from '@payloadcms/ui';
import { useEffect, useRef } from 'react';

import { pairRange } from './pairRange.js';

const toDate = (value: unknown): Date | null =>
  typeof value === 'string' || value instanceof Date ? new Date(value) : null;

const toValue = (date: Date | null) => (date ? date.toISOString() : null);

/**
 * Keeps a calendar or timeline view's start and end fields in order while the user edits the
 * record: a start moved past the end moves the end by as much, and an end set before the start
 * swaps the two. Renders nothing; values the form loads are left as they are.
 */
export function PanelRangeGuard({ end, start }: { end: string; start: string }) {
  const startField = useField<Date | null | string>({ path: start });
  const endField = useField<Date | null | string>({ path: end });
  const modified = useFormModified();
  const last = useRef({ end: endField.value, start: startField.value });

  useEffect(() => {
    const previous = last.current;
    last.current = { end: endField.value, start: startField.value };
    const startMoved = startField.value !== previous.start;
    const endMoved = endField.value !== previous.end;
    if (!modified || startMoved === endMoved) return;

    const before = toDate(startMoved ? previous.start : previous.end);
    const pair = pairRange({
      changed: startMoved ? 'start' : 'end',
      end: toDate(endField.value),
      previous: before,
      start: toDate(startField.value),
    });

    const nextStart = toValue(pair.start);
    const nextEnd = toValue(pair.end);

    if (nextStart !== toValue(toDate(startField.value))) startField.setValue(nextStart);
    if (nextEnd !== toValue(toDate(endField.value))) endField.setValue(nextEnd);
  }, [endField, modified, startField]);

  return null;
}

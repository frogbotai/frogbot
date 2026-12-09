'use client';

import { createContext, useContext } from 'react';

const DoneRecordsContext = createContext<ReadonlySet<string> | undefined>(undefined);

/**
 * The ids of the done records a view shows, for cells whose row data leaves out the
 * `useAsDone` field (a list selects only its columns).
 */
export const DoneRecordsProvider = DoneRecordsContext.Provider;

/** Whether the view marked this record done; `false` outside a `DoneRecordsProvider`. */
export function useDoneRecord(id: unknown): boolean {
  const done = useContext(DoneRecordsContext);

  return id !== undefined && id !== null && done?.has(String(id)) === true;
}

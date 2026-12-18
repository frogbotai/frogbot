'use client';

import { createContext, use } from 'react';

/** The tool calls waiting for the person's answer or approval, by tool call id. */
export const WaitingDecisionsContext = createContext<ReadonlySet<string>>(new Set());

export function useWaitingDecisions(): ReadonlySet<string> {
  return use(WaitingDecisionsContext);
}

export const WAITING_SELECTOR = '[data-waiting-tool-call]';

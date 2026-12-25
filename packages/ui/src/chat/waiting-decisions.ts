'use client';

import { createContext, use } from 'react';

/** The tool calls waiting for the person's answer or approval, by tool call id. */
export type WaitingDecisions = {
  /** Waiting in the thread. */
  inline: ReadonlySet<string>;
  /** Drawn in the composer's place, which the thread leaves out until answered. */
  docked: ReadonlySet<string>;
};

export const WaitingDecisionsContext = createContext<WaitingDecisions>({
  inline: new Set(),
  docked: new Set(),
});

export function useWaitingDecisions(): WaitingDecisions {
  return use(WaitingDecisionsContext);
}

export const WAITING_SELECTOR = '[data-waiting-tool-call]';

/** Whether a waiting call of `tool` shows in the composer's place, from the agent's `composerTools`. */
export function waitsInComposer(tool: string, composerTools: readonly string[] | undefined) {
  return composerTools?.includes(tool) ?? false;
}

'use client';

import { createContext, use } from 'react';

/** The tool calls waiting for the person's answer or approval, by tool call id. */
export const WaitingDecisionsContext = createContext<ReadonlySet<string>>(new Set());

export function useWaitingDecisions(): ReadonlySet<string> {
  return use(WaitingDecisionsContext);
}

export const WAITING_SELECTOR = '[data-waiting-tool-call]';

/**
 * Whether a waiting call of `tool` shows in the composer's place, from the agent's
 * `composerTools`: an exact name, or `<server>_*` for every tool of an MCP server.
 */
export function waitsInComposer(tool: string, composerTools: readonly string[] | undefined) {
  return (
    composerTools?.some((entry) =>
      entry.endsWith('_*') ? tool.startsWith(entry.slice(0, -1)) : entry === tool,
    ) ?? false
  );
}

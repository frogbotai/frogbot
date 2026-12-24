import type { ModelMessage } from 'ai';

import type { ToolCtx } from './types.js';

/** What an agent run knows about one tool call beyond its `ctx`. */
export type ToolCallInfo = {
  /** The messages the model was sent for the step that made the call. */
  messages: readonly ModelMessage[];
  /** The agent's `repoContext`. */
  repoContext: boolean;
};

const calls = new WeakMap<ToolCtx, ToolCallInfo>();

/** Records what the run knows about the call made with `ctx`. */
export function setToolCallInfo(ctx: ToolCtx, info: ToolCallInfo): void {
  calls.set(ctx, info);
}

/** What the run knows about the call made with `ctx`, or `undefined` outside an agent run. */
export function toolCallInfo(ctx: ToolCtx): ToolCallInfo | undefined {
  return calls.get(ctx);
}

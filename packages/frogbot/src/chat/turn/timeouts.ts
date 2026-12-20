import type { TextStreamPart, ToolSet } from 'ai';

import type { ToolActivity } from '../../agents/tools.js';
import type { AgentTurnOptions } from '../../agents/types.js';
import { frogbotError } from '../../errors/catalog.js';

export const DEFAULT_IDLE_TIMEOUT = 5 * 60_000;
export const DEFAULT_TOOL_IDLE_TIMEOUT = 10 * 60_000;

const CHECK_INTERVAL = 1_000;

export type TurnWatchdog = {
  signal: AbortSignal;
  /** Records a model stream part: model output, or a tool call starting or settling. */
  part: (part: TextStreamPart<ToolSet>) => void;
  /**
   * Records a tool call starting or ending, or its `ctx.output` or `ctx.heartbeat()`. An approved
   * call runs without a `tool-call` part, so its `start` is the only sign it runs.
   */
  tool: (activity: ToolActivity) => void;
  stop: () => void;
};

/**
 * Stops a turn that has gone quiet: no model output for `idleTimeoutMs` while no tool runs, or a
 * running tool silent for `toolIdleTimeoutMs`, or the whole turn past `maxDurationMs`.
 */
export function turnWatchdog({
  idleTimeoutMs = DEFAULT_IDLE_TIMEOUT,
  toolIdleTimeoutMs = DEFAULT_TOOL_IDLE_TIMEOUT,
  maxDurationMs = false,
}: AgentTurnOptions = {}): TurnWatchdog {
  const controller = new AbortController();
  const startedAt = Date.now();
  const tools = new Map<string, number>();
  let modelAt = startedAt;

  const timeout = (detail: string) => {
    controller.abort(frogbotError('turn.timed-out', detail));
  };

  const check = () => {
    const now = Date.now();

    if (maxDurationMs !== false && now - startedAt >= maxDurationMs) {
      timeout(`The turn ran longer than its ${seconds(maxDurationMs)} limit.`);

      return;
    }

    if (tools.size > 0) {
      const quiet = Math.min(...tools.values());

      if (toolIdleTimeoutMs !== false && now - quiet >= toolIdleTimeoutMs) {
        timeout(`A tool sent no output or heartbeat for ${seconds(toolIdleTimeoutMs)}.`);
      }

      return;
    }

    if (idleTimeoutMs !== false && now - modelAt >= idleTimeoutMs) {
      timeout(`The model sent nothing for ${seconds(idleTimeoutMs)}.`);
    }
  };

  const timer = setInterval(check, CHECK_INTERVAL);

  timer.unref?.();

  return {
    signal: controller.signal,
    part: (part) => {
      const now = Date.now();

      modelAt = now;

      if (part.type === 'tool-call' && !part.providerExecuted) tools.set(part.toolCallId, now);
      else if (
        part.type === 'tool-result' ||
        part.type === 'tool-error' ||
        part.type === 'tool-approval-request'
      ) {
        tools.delete(
          part.type === 'tool-approval-request' ? part.toolCall.toolCallId : part.toolCallId,
        );
      } else if (part.type === 'finish-step') tools.clear();
    },
    tool: ({ toolCallId, state }) => {
      if (state === 'end') tools.delete(toolCallId);
      else if (state === 'start' || tools.has(toolCallId)) tools.set(toolCallId, Date.now());
    },
    stop: () => clearInterval(timer),
  };
}

function seconds(ms: number): string {
  return ms % 60_000 === 0 ? `${ms / 60_000} min` : `${ms / 1000} s`;
}

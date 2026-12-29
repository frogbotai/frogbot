import type { JSONValue, ModelMessage, Tool, ToolSet } from 'ai';
import { tool as aiTool } from 'ai';
import { z } from 'zod';

import { sortKeys } from '../chat/modelInput/sortKeys.js';
import { ToolFailure } from '../chat/toolErrorText.js';
import type { AnyTool, Tool as FrogBotTool, ToolCtx, ToolOutputLimits } from '../tools/types.js';
import { isClientTool } from '../tools/types.js';
import { toolFilePart } from '../uploads/toolFiles.js';

export const MAX_TOOL_OUTPUT_LINES = 2000;

export const MAX_TOOL_OUTPUT_BYTES = 50 * 1024;

export const SKIPPED_FOR_CLIENT_INPUT = {
  skipped: true,
  reason:
    'Not run: this step also asked the user for input. Call the tool again after the answer if it is still needed.',
} as const;

type WithToolCtx<TOOL> =
  TOOL extends Tool<infer INPUT, infer OUTPUT> ? Tool<INPUT, OUTPUT, ToolCtx> : never;

export type AISDKTools = Record<
  string,
  WithToolCtx<ToolSet[string]> &
    Pick<
      ToolSet[string],
      'execute' | 'onInputAvailable' | 'onInputStart' | 'onInputDelta' | 'needsApproval'
    >
>;

/**
 * A tool call's live output (`delta`, starting at character `offset`), its `start` or `end`, or a
 * heartbeat (none of them).
 */
export type ToolActivity = {
  toolCallId: string;
  offset?: number;
  delta?: string;
  state?: 'start' | 'end';
};

/** Receives each tool call's live output and heartbeats during a chat turn. */
export type ToolActivitySink = (activity: ToolActivity) => void;

/** A tool call about to run. */
export type StartedCall = { toolCallId: string; toolName: string; input: unknown };

/** Records a tool call before it runs. The call doesn't run when this rejects. */
export type ToolStartSink = (call: StartedCall) => Promise<void>;

type ToolSinks = { onToolActivity?: ToolActivitySink; onToolStart?: ToolStartSink };

type RunToolCtx = ToolCtx & ToolSinks;

export type ToAISDKToolsOptions = {
  skip?: (messages: ModelMessage[]) => boolean;
};

export function toAISDKTools(
  tools: readonly AnyTool[] | undefined,
  { skip }: ToAISDKToolsOptions = {},
): AISDKTools {
  if (!tools || tools.length === 0) return {};

  return Object.fromEntries(
    tools.map((t) => [
      t.slug,
      isClientTool(t)
        ? aiTool({
            description: t.description,
            inputSchema: t.inputSchema,
            outputSchema: t.outputSchema,
          })
        : aiTool({
            description: t.description,
            inputSchema: t.inputSchema,
            contextSchema: z.custom<RunToolCtx>(),
            execute: async (input, { context, messages, abortSignal, toolCallId }) => {
              if (skip?.(messages)) return SKIPPED_FOR_CLIENT_INPUT;
              const { onToolActivity, onToolStart, ...rest } = context;
              const ctx = { ...rest, agent: { ...rest.agent, toolCallId } };
              const live = liveToolCall(toolCallId, onToolActivity);

              onToolActivity?.({ toolCallId, state: 'start' });

              try {
                await onToolStart?.({ toolCallId, toolName: t.slug, input });

                return await t.execute(input, {
                  ...ctx,
                  ...(abortSignal && { abortSignal }),
                  output: live.output,
                  heartbeat: live.heartbeat,
                });
              } catch (error) {
                throw new ToolFailure(error);
              } finally {
                live.close();
                onToolActivity?.({ toolCallId, state: 'end' });
              }
            },
            ...(t.modelOutput
              ? { toModelOutput: ({ output }) => modelOutputOf(t, output) }
              : {
                  toModelOutput: ({ output }) =>
                    t.maxOutput === false
                      ? wholeToolOutput(output)
                      : capToolOutput(output, t.maxOutput ?? {}),
                }),
          }),
    ]),
  );
}

export function toAISDKToolsContext(
  tools: readonly AnyTool[] | undefined,
  ctx: ToolCtx,
  { onToolActivity, onToolStart }: ToolSinks = {},
): Record<string, RunToolCtx> {
  const context: RunToolCtx = {
    ...ctx,
    ...(onToolActivity ? { onToolActivity } : {}),
    ...(onToolStart ? { onToolStart } : {}),
  };

  return Object.fromEntries(
    (tools ?? []).filter((t) => !isClientTool(t)).map((t) => [t.slug, context]),
  );
}

function liveToolCall(toolCallId: string, sink: ToolActivitySink | undefined) {
  let offset = 0;
  let open = true;

  return {
    output: (delta: string) => {
      if (!open || !sink) return;

      const text = String(delta);

      if (text === '') {
        sink({ toolCallId });

        return;
      }

      sink({ toolCallId, offset, delta: text });
      offset += text.length;
    },
    heartbeat: () => {
      if (open) sink?.({ toolCallId });
    },
    close: () => {
      open = false;
    },
  };
}

function isSkipped(output: unknown): boolean {
  return (
    typeof output === 'object' &&
    output !== null &&
    'skipped' in output &&
    'reason' in output &&
    output.reason === SKIPPED_FOR_CLIENT_INPUT.reason
  );
}

function modelOutputOf(
  { modelOutput, maxOutput }: Pick<FrogBotTool, 'modelOutput' | 'maxOutput'>,
  output: unknown,
) {
  const limits = maxOutput || {};

  if (isSkipped(output)) return capToolOutput(output, limits);

  try {
    const shown: unknown = modelOutput!(sortKeys(output));

    if (!isModelOutput(shown)) return capToolOutput(output, limits);

    return {
      type: 'content' as const,
      value: [
        {
          type: 'text' as const,
          text: maxOutput === false ? shown.text : capText(shown.text, limits),
        },
        ...(shown.files ?? []).map(toolFilePart),
      ],
    };
  } catch {
    return capToolOutput(output, limits);
  }
}

function isModelOutput(value: unknown): value is { text: string; files?: string[] } {
  if (!value || typeof value !== 'object' || !('text' in value)) return false;
  if (typeof value.text !== 'string') return false;
  if (!('files' in value) || value.files === undefined) return true;

  return Array.isArray(value.files) && value.files.every((file) => typeof file === 'string');
}

function wholeToolOutput(output: unknown) {
  return typeof output === 'string'
    ? { type: 'text' as const, value: output }
    : {
        type: 'json' as const,
        value: sortKeys(JSON.parse(JSON.stringify(output) ?? 'null') as JSONValue),
      };
}

function capToolOutput(output: unknown, limits: ToolOutputLimits) {
  const whole = wholeToolOutput(output);
  const text = whole.type === 'text' ? whole.value : JSON.stringify(whole.value, null, 2);
  const capped = capText(text, limits);

  return capped === text ? whole : { type: 'text' as const, value: capped };
}

function capText(
  text: string,
  {
    lines: maxLines = MAX_TOOL_OUTPUT_LINES,
    bytes: maxBytes = MAX_TOOL_OUTPUT_BYTES,
  }: ToolOutputLimits,
): string {
  const lines = text.split('\n');

  if (text.endsWith('\n')) lines.pop();

  if (lines.length <= maxLines && Buffer.byteLength(text, 'utf8') <= maxBytes) return text;

  const kept: string[] = [];
  let bytes = 0;
  let cut = false;

  for (const line of lines.slice(0, maxLines)) {
    const separator = kept.length > 0 ? 1 : 0;
    const size = Buffer.byteLength(line, 'utf8') + separator;

    if (bytes + size > maxBytes) {
      const start = utf8Start(line, maxBytes - bytes - separator);

      if (start) {
        kept.push(start);
        cut = true;
      }

      break;
    }

    kept.push(line);
    bytes += size;
  }

  const shown = kept.length > 0 ? `lines 1-${kept.length}` : '0 lines';
  const cutNote = cut ? `, line ${kept.length} cut` : '';
  const marker = `[showing ${shown} of ${lines.length}${cutNote}; output truncated]`;

  return kept.length > 0 ? `${kept.join('\n')}\n${marker}` : marker;
}

function utf8Start(line: string, maxBytes: number): string {
  if (maxBytes <= 0) return '';

  const buffer = Buffer.from(line, 'utf8');
  let end = Math.min(maxBytes, buffer.length);

  while (end > 0 && (buffer[end] & 0b1100_0000) === 0b1000_0000) end -= 1;

  return buffer.subarray(0, end).toString('utf8');
}

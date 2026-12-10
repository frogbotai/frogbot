import type { Tool, ToolExecutionOptions, ToolSet, UIMessage } from 'ai';
import { isToolUIPart } from 'ai';

import type { AfterTurnHook, BeforeTurnHook } from '../chat/turn/turnHooks.js';
import type { DocID } from '../collections/config/types.js';
import type { Logger } from '../frogbot.js';
import type { ToolCtx } from '../tools/types.js';
import type { FrogBotRequest } from '../types/request.js';
import { isRecord } from '../utilities/isRecord.js';

/** What every tool and turn hook gets. */
export type HookBase = {
  req: FrogBotRequest;
  agent: { slug: string };
  /** The chat the run belongs to. Absent on a run outside a chat. */
  chat?: { id: DocID };
  /** The chat's mode, a free-form string the app chooses. FrogBot never reads it. */
  mode?: string;
};

/** What the tool hooks get: one call of one server tool. */
export type ToolHookArgs = HookBase & {
  tool: { slug: string };
  input: unknown;
};

/**
 * Runs before a call, before any approval, so the approval and the person see the input it
 * returns. Return a new input, or nothing to keep it. Throw to block the call: the model reads
 * the error's message.
 */
export type BeforeToolCallHook = (args: Readonly<ToolHookArgs>) => unknown;

/** Runs after `execute`, with its result or error. `{ result }` replaces what the model sees. */
export type AfterToolCallHook = (
  args: Readonly<ToolHookArgs> & { result?: unknown; error?: unknown },
) => { result: unknown } | void | Promise<{ result: unknown } | void>;

/** Hooks around an agent's tool calls and turns. A plugin adds its own by mapping over agents. */
export type AgentHooks = {
  beforeToolCall?: BeforeToolCallHook[];
  afterToolCall?: AfterToolCallHook[];
  beforeTurn?: BeforeTurnHook[];
  afterTurn?: AfterTurnHook[];
};

/** What the model reads when a `beforeToolCall` hook throws without a message. */
export const HOOK_BLOCKED = 'Not run: a hook blocked this call.';

/** What the model reads when an `afterToolCall` hook throws: the result is never sent. */
export const HOOK_FAILED = 'The tool ran, but a hook failed while checking its result.';

const HOOK_NAMES = ['beforeToolCall', 'afterToolCall', 'beforeTurn', 'afterTurn'] as const;

/** Throws unless every hook list on an agent is an array of functions. */
export function assertAgentHooks(hooks: unknown, label: string): void {
  if (hooks === undefined) return;

  if (!isRecord(hooks)) throw new Error(`[frogbot] ${label} \`hooks\` must be an object.`);

  for (const name of HOOK_NAMES) {
    const list = hooks[name];

    if (list === undefined) continue;

    if (!Array.isArray(list) || list.some((hook) => typeof hook !== 'function')) {
      throw new Error(`[frogbot] ${label} \`hooks.${name}\` must be an array of functions.`);
    }
  }
}

/** The hook arguments every tool hook shares, from the run's tool context. */
export function hookBase(ctx: ToolCtx): HookBase {
  return {
    req: ctx.req,
    agent: { slug: ctx.agent.slug },
    ...(ctx.chat ? { chat: ctx.chat } : {}),
    ...(ctx.mode === undefined ? {} : { mode: ctx.mode }),
  };
}

export type PreparedToolCall = { input: unknown; blocked?: never } | { blocked: string };

/**
 * Runs every `beforeToolCall` hook in order, each getting the input the one before returned.
 * A hook that throws blocks the call with its error's message.
 */
export async function prepareToolCall({
  hooks,
  base,
  tool,
  input,
  logger,
}: {
  hooks: AgentHooks;
  base: HookBase;
  tool: string;
  input: unknown;
  logger: Pick<Logger, 'error'>;
}): Promise<PreparedToolCall> {
  let value = input;

  for (const hook of hooks.beforeToolCall ?? []) {
    let next: unknown;

    try {
      next = await hook({ ...base, tool: { slug: tool }, input: frozen(value) });
    } catch (error) {
      logger.error(
        { err: error, tool, agent: base.agent.slug },
        `[frogbot] A beforeToolCall hook blocked '${tool}'.`,
      );

      const message = error instanceof Error ? error.message.trim() : '';

      return { blocked: message || HOOK_BLOCKED };
    }

    if (next !== undefined) value = next;
  }

  return { input: value };
}

/**
 * The inputs saved with the approvals in these messages, by tool call ID: what `beforeToolCall`
 * left when each call asked, so an approved call runs it without running the hooks again.
 */
export function storedToolInputs(messages: readonly UIMessage[]): Map<string, unknown> {
  const inputs = new Map<string, unknown>();

  for (const message of messages) {
    if (message.role !== 'assistant') continue;

    for (const part of message.parts) {
      if (!isToolUIPart(part)) continue;

      const descriptor = part.approval?.descriptor;

      if (isRecord(descriptor) && Object.hasOwn(descriptor, 'input')) {
        inputs.set(part.toolCallId, descriptor.input);
      }
    }
  }

  return inputs;
}

const runInputs = new WeakMap<ToolCtx, Map<string, unknown>>();

/**
 * Ties a run's tool context to its prepared inputs: each call's input after `beforeToolCall`, by
 * tool call ID, so `execute` runs the input the hooks returned and a person approved.
 */
export function bindToolInputs(ctx: ToolCtx, inputs: Map<string, unknown>): void {
  runInputs.set(ctx, inputs);
}

/**
 * The input a call runs with: the one prepared for it this run or stored with its approval, or,
 * when there is none, what the `beforeToolCall` hooks return now.
 */
export async function inputForExecute({
  hooks,
  ctx,
  tool,
  toolCallId,
  input,
  logger,
}: {
  hooks: AgentHooks | undefined;
  ctx: ToolCtx;
  tool: string;
  toolCallId: string;
  input: unknown;
  logger: Pick<Logger, 'error'>;
}): Promise<unknown> {
  const inputs = runInputs.get(ctx);

  if (inputs?.has(toolCallId)) return inputs.get(toolCallId);

  if (!hooks?.beforeToolCall?.length) return input;

  const prepared = await prepareToolCall({ hooks, base: hookBase(ctx), tool, input, logger });

  if (prepared.blocked !== undefined) throw new Error(prepared.blocked);

  return prepared.input;
}

/**
 * Runs one call's `execute`, then every `afterToolCall` hook in order, each seeing the result
 * the one before left. A hook that throws turns the call into an error that hides the result.
 */
export async function runToolCall({
  hooks,
  base,
  tool,
  input,
  execute,
  logger,
}: {
  hooks: AgentHooks | undefined;
  base: HookBase;
  tool: string;
  input: unknown;
  execute: () => unknown;
  logger: Pick<Logger, 'error'>;
}): Promise<unknown> {
  const after = hooks?.afterToolCall ?? [];

  if (after.length === 0) return execute();

  let outcome: { result: unknown } | { error: unknown };

  try {
    outcome = { result: await execute() };
  } catch (error) {
    outcome = { error };
  }

  const args = { ...base, tool: { slug: tool }, input: frozen(input) };

  for (const hook of after) {
    let next: unknown;

    try {
      next = await hook({ ...args, ...outcome });
    } catch (error) {
      logger.error(
        { err: error, tool, agent: base.agent.slug },
        `[frogbot] An afterToolCall hook threw on '${tool}'; the result is withheld.`,
      );

      throw new Error(HOOK_FAILED);
    }

    if (isRecord(next) && Object.hasOwn(next, 'result')) outcome = { result: next.result };
  }

  if ('error' in outcome) throw outcome.error;

  return outcome.result;
}

/**
 * Wraps each tool's `execute` with the hooks, as MCP tools need: they bypass `toAISDKTools`.
 * The call runs its prepared input, then `afterToolCall`.
 */
export function withToolHooks({
  tools,
  hooks,
  ctx,
  logger,
}: {
  tools: ToolSet;
  hooks: AgentHooks | undefined;
  ctx: ToolCtx;
  logger: Pick<Logger, 'error'>;
}): ToolSet {
  if (!hooks?.beforeToolCall?.length && !hooks?.afterToolCall?.length) return tools;

  const base = hookBase(ctx);

  return Object.fromEntries(
    Object.entries(tools).map(([name, tool]) => {
      const execute = tool.execute;

      if (!execute) return [name, tool];

      return [
        name,
        {
          ...tool,
          execute: async (raw: unknown, options: ToolExecutionOptions<never>) => {
            const input = await inputForExecute({
              hooks,
              ctx,
              tool: name,
              toolCallId: options.toolCallId,
              input: raw,
              logger,
            });

            return runToolCall({
              hooks,
              base,
              tool: name,
              input,
              execute: () => execute(input, options),
              logger,
            });
          },
        } as Tool,
      ];
    }),
  );
}

function frozen(value: unknown): unknown {
  return deepFreeze(structuredClone(value));
}

function deepFreeze(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return value;

  for (const child of Object.values(value)) deepFreeze(child);

  return Object.freeze(value);
}

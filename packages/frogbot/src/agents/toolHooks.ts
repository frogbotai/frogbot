import type { Tool, ToolExecutionOptions, ToolSet } from 'ai';

import type { AIChatMode } from '../ai/types.js';
import type { AfterTurnHook, BeforeTurnHook } from '../chat/turn/turnHooks.js';
import type { DocID } from '../collections/config/types.js';
import type { Logger } from '../frogbot.js';
import { readApprovalMode } from '../tools/approval.js';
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
 * Returns the call's input, changed or not, before anyone approves it. Must be pure,
 * deterministic and idempotent: it runs again when an approval resumes and when the chat's
 * history loads, and the input it returns must match the stored one. `undefined` keeps the input.
 */
export type TransformToolInputHook = (args: ToolHookArgs) => unknown;

export type ToolCallDecision = {
  /** `deny` never runs the tool; `ask` waits for a person; `allow` settles a tool's own `ask`. */
  decision: 'allow' | 'ask' | 'deny';
  /** Shown to the person on `ask`, and sent to the model as the result on `deny`. */
  reason?: string;
  /**
   * On `ask`: what a person's "allow for this chat" covers, with the tool. Later calls whose
   * asking hooks give the same keys run unasked in that chat. Default: the whole tool.
   */
  grantKey?: string;
  /**
   * On `ask`: approving the call also switches the chat to this mode, such as `build` when a
   * person accepts a plan. Only the person's approval switches it; denying keeps the mode, and
   * the call can't be allowed for the whole chat.
   */
  switchMode?: string;
};

/** Decides one call. Its input is read-only. Returning nothing leaves the call to the others. */
export type BeforeToolCallHook = (
  args: Readonly<ToolHookArgs>,
) => ToolCallDecision | void | Promise<ToolCallDecision | void>;

/** Runs after `execute`, with its result or error. `{ result }` replaces what the model sees. */
export type AfterToolCallHook = (
  args: Readonly<ToolHookArgs> & { result?: unknown; error?: unknown },
) => { result: unknown } | void | Promise<{ result: unknown } | void>;

/** Hooks around tool calls and turns, on the root `hooks` and on an agent. Config hooks run first. */
export type AgentHooks = {
  transformToolInput?: TransformToolInputHook[];
  beforeToolCall?: BeforeToolCallHook[];
  afterToolCall?: AfterToolCallHook[];
  beforeTurn?: BeforeTurnHook[];
  afterTurn?: AfterTurnHook[];
};

export type ToolCallVerdict = {
  decision?: ToolCallDecision['decision'];
  reason?: string;
  grantKey?: string;
  switchMode?: string;
};

/** What the model reads when a hook denies a call without a reason, or a hook fails. */
export const HOOK_DENIED = 'Not run: a hook blocked this call.';

/** What the model reads when a `transformToolInput` hook throws: the call never runs. */
export const HOOK_INPUT_FAILED = 'Not run: a hook failed while preparing this call.';

/** What the model reads when an `afterToolCall` hook throws: the result is never sent. */
export const HOOK_FAILED = 'The tool ran, but a hook failed while checking its result.';

const HOOK_NAMES = [
  'transformToolInput',
  'beforeToolCall',
  'afterToolCall',
  'beforeTurn',
  'afterTurn',
] as const;

const RANK = { allow: 1, ask: 2, deny: 3 } as const;

/** Joins the root hooks and an agent's hooks, root first, keeping only non-empty arrays. */
export function mergeAgentHooks(
  root: AgentHooks | undefined,
  agent: AgentHooks | undefined,
  label: string,
): AgentHooks | undefined {
  const merged: AgentHooks = {};

  for (const name of HOOK_NAMES) {
    const hooks = [
      ...checkHooks(root?.[name], `\`hooks.${name}\``),
      ...checkHooks(agent?.[name], `${label} \`hooks.${name}\``),
    ];

    if (hooks.length > 0) Object.assign(merged, { [name]: hooks });
  }

  return Object.keys(merged).length > 0 ? merged : undefined;
}

function checkHooks(hooks: unknown, label: string): unknown[] {
  if (hooks === undefined) return [];

  if (!Array.isArray(hooks) || hooks.some((hook) => typeof hook !== 'function')) {
    throw new Error(`[frogbot] ${label} must be an array of functions.`);
  }

  return hooks;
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

/** Runs every `transformToolInput` hook in order on one call's input. */
export async function transformToolInput({
  hooks,
  base,
  tool,
  input,
}: {
  hooks: AgentHooks;
  base: HookBase;
  tool: string;
  input: unknown;
}): Promise<unknown> {
  let value = input;

  for (const hook of hooks.transformToolInput ?? []) {
    const next = await hook({ ...base, tool: { slug: tool }, input: structuredClone(value) });

    if (next !== undefined) value = next;
  }

  return value;
}

/**
 * The `experimental_refineToolInput` map for these tools: each runs `transformToolInput`.
 * Undefined when no hook transforms input.
 */
export function toolRefiners({
  hooks,
  base,
  tools,
  logger,
}: {
  hooks: AgentHooks | undefined;
  base: HookBase;
  tools: readonly string[];
  logger: Pick<Logger, 'error'>;
}): Record<string, (input: unknown) => Promise<unknown>> | undefined {
  if (!hooks?.transformToolInput?.length || tools.length === 0) return undefined;

  return Object.fromEntries(
    tools.map((tool) => [
      tool,
      async (input: unknown) => {
        try {
          return await transformToolInput({ hooks, base, tool, input });
        } catch (error) {
          logger.error(
            { err: error, tool, agent: base.agent.slug },
            `[frogbot] A transformToolInput hook threw on '${tool}'; the call is not run.`,
          );

          throw new Error(HOOK_INPUT_FAILED);
        }
      },
    ]),
  );
}

/** The refiners a chat's messages validate with, so a transformed call's stored input checks out. */
export function chatToolRefiners({
  req,
  agent,
  chatId,
  tools,
  mode,
}: {
  req: FrogBotRequest;
  agent: string;
  chatId?: DocID;
  tools: object | undefined;
  /** The mode the checked calls were made in. */
  mode?: string;
}): ReturnType<typeof toolRefiners> {
  return toolRefiners({
    hooks: req.frogbot.agents?.[agent]?.config.hooks,
    base: {
      req,
      agent: { slug: agent },
      ...(chatId === undefined ? {} : { chat: { id: chatId } }),
      ...(mode === undefined ? {} : { mode }),
    },
    tools: Object.keys(tools ?? {}),
    logger: req.frogbot.logger,
  });
}

/** The mode a resubmitted message's approvals were made in, from their approval `descriptor`. */
export function resubmittedMode(messages: unknown): string | undefined {
  const last: unknown = Array.isArray(messages) ? messages.at(-1) : undefined;
  const parts: unknown = isRecord(last) ? last.parts : undefined;

  if (!Array.isArray(parts)) return undefined;

  for (const part of parts as unknown[]) {
    const approval = isRecord(part) ? part.approval : undefined;
    const mode = isRecord(approval) ? readApprovalMode(approval.descriptor) : undefined;

    if (mode !== undefined) return mode;
  }

  return undefined;
}

/**
 * Runs every `beforeToolCall` hook in order. Only `deny` stops the rest; otherwise `deny` wins
 * over `ask`, and `ask` over `allow`. A hook that throws or returns junk denies the call.
 */
export async function decideToolCall({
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
}): Promise<ToolCallVerdict> {
  const args = { ...base, tool: { slug: tool }, input: frozen(input) };
  let verdict: ToolCallVerdict = {};
  const askKeys: Array<string | null> = [];
  const switchModes = new Set<string>();

  for (const hook of hooks.beforeToolCall ?? []) {
    let result: unknown;

    try {
      result = await hook(args);
    } catch (error) {
      logger.error(
        { err: error, tool, agent: base.agent.slug },
        `[frogbot] A beforeToolCall hook threw on '${tool}'; the call is denied.`,
      );

      return { decision: 'deny', reason: HOOK_DENIED };
    }

    if (result === undefined || result === null) continue;

    if (!isDecision(result)) {
      logger.error(
        { tool, agent: base.agent.slug, result },
        `[frogbot] A beforeToolCall hook returned an invalid value on '${tool}'; the call is denied.`,
      );

      return { decision: 'deny', reason: HOOK_DENIED };
    }

    if (result.decision === 'deny') {
      return { decision: 'deny', reason: result.reason?.trim() || HOOK_DENIED };
    }

    if (result.decision === 'ask') {
      askKeys.push(result.grantKey ?? null);

      if (result.switchMode) switchModes.add(result.switchMode);
    }

    if (!verdict.decision || RANK[result.decision] > RANK[verdict.decision]) {
      verdict = {
        decision: result.decision,
        ...(result.reason?.trim() ? { reason: result.reason } : {}),
      };
    }
  }

  const grantKey = askKeys.some((key) => key !== null) ? JSON.stringify(askKeys) : undefined;
  const [switchMode] = switchModes.size === 1 ? switchModes : [];

  return {
    ...verdict,
    ...(grantKey === undefined ? {} : { grantKey }),
    ...(switchMode === undefined ? {} : { switchMode }),
  };
}

function isDecision(value: unknown): value is ToolCallDecision {
  return (
    isRecord(value) &&
    typeof value.decision === 'string' &&
    Object.hasOwn(RANK, value.decision) &&
    (value.reason === undefined || typeof value.reason === 'string') &&
    (value.grantKey === undefined || typeof value.grantKey === 'string') &&
    (value.switchMode === undefined ||
      (typeof value.switchMode === 'string' && value.switchMode.length > 0))
  );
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

/** Wraps each tool's `execute` in `runToolCall`, as MCP tools need: they bypass `toAISDKTools`. */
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
  if (!hooks?.afterToolCall?.length) return tools;

  const base = hookBase(ctx);

  return Object.fromEntries(
    Object.entries(tools).map(([name, tool]) => {
      const execute = tool.execute;

      if (!execute) return [name, tool];

      return [
        name,
        {
          ...tool,
          execute: (input: unknown, options: ToolExecutionOptions<never>) =>
            runToolCall({
              hooks,
              base,
              tool: name,
              input,
              execute: () => execute(input, options),
              logger,
            }),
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

/**
 * The mode switch a verdict offers the person, when `ai.chat.modes` lists it. Any other is dropped
 * and logged, so an app without modes never offers one.
 */
export function offeredSwitchMode({
  verdict,
  modes,
  tool,
  logger,
}: {
  verdict: ToolCallVerdict | undefined;
  modes: readonly Pick<AIChatMode, 'value'>[] | undefined;
  tool: string;
  logger: Pick<Logger, 'error'>;
}): string | undefined {
  const switchMode = verdict?.decision === 'ask' ? verdict.switchMode : undefined;

  if (switchMode === undefined || modes?.some(({ value }) => value === switchMode)) {
    return switchMode;
  }

  logger.error(
    { tool, switchMode },
    `[frogbot] A beforeToolCall hook offered switchMode '${switchMode}' on '${tool}', which ${modes ? "isn't in ai.chat.modes" : 'needs ai.chat.modes'}; the offer is dropped.`,
  );

  return undefined;
}

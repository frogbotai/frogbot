import type { ToolApprovalStatus } from 'ai';

import type { ToolCallVerdict } from '../agents/toolHooks.js';
import { HOOK_DENIED } from '../agents/toolHooks.js';
import type { Logger } from '../frogbot.js';
import type { FrogBotRequest } from '../types/request.js';
import { isRecord } from '../utilities/isRecord.js';
import type { ToolCtx } from './types.js';

/** `'ask'` pauses for a person unless the chat auto-approves; `'required'` always pauses. */
export type ToolApprovalMode = 'ask' | 'required';

export type ToolApprovalResult =
  false | ToolApprovalMode | { mode: false | ToolApprovalMode; reason?: string };

/** Decides per call whether a person approves it, with an optional reason shown to them. */
export type ToolApproval = (
  args: {
    input: unknown;
    req: FrogBotRequest;
    agent: ToolCtx['agent'];
    tool: { slug: string };
  } & Pick<ToolCtx, 'chat' | 'mode'>,
) => ToolApprovalResult | Promise<ToolApprovalResult>;

/**
 * A person's "allow for this chat": later calls of `tool` whose deciding `ask` has this `key`
 * (none for a tool's own `ask`) run unasked in that chat. Stored on the chat; never settles
 * `required` or a `deny`.
 */
export type ToolGrant = { tool: string; key?: string };

/**
 * What a run offers the person answering one call: the grant they may allow for the whole chat,
 * and the mode approving switches the chat to.
 */
export type ToolApprovalOffer = { grant?: ToolGrant; switchMode?: string };

/**
 * What a call's approval request carries as its `descriptor`: its offer, and the mode the call
 * was made in.
 */
export type ToolApprovalDescriptor = ToolApprovalOffer & { mode?: string };

export type ToolApprovalOption = false | ToolApprovalMode | ToolApproval;

export type ResolvedToolApproval = { mode: false | ToolApprovalMode; reason?: string };

/** What the model reads when a call needs a person and nobody can answer in this run. */
export const NOT_APPROVABLE =
  "Not run: this tool needs a person's approval, and nobody can approve it in this run.";

const modes: readonly unknown[] = [false, 'ask', 'required'];

/** Throws unless `value` is a valid `approval` option. */
export function assertToolApproval(value: unknown, label: string): void {
  if (value === undefined || typeof value === 'function' || modes.includes(value)) return;

  throw new Error(
    `[frogbot] ${label} \`approval\` must be false, 'ask', 'required' or a function.`,
  );
}

/** Runs a tool's `approval` option for one call. A rule that throws or returns junk asks. */
export async function resolveToolApproval({
  approval,
  input,
  req,
  agent,
  tool,
  chat,
  mode,
  logger,
}: {
  approval: ToolApprovalOption | undefined;
  input: unknown;
  req: FrogBotRequest;
  agent: ToolCtx['agent'];
  tool: { slug: string };
  logger: Pick<Logger, 'error'>;
} & Pick<ToolCtx, 'chat' | 'mode'>): Promise<ResolvedToolApproval> {
  if (typeof approval !== 'function') return { mode: approval ?? false };

  try {
    const result = await approval({
      input,
      req,
      agent,
      tool,
      ...(chat ? { chat } : {}),
      ...(mode === undefined ? {} : { mode }),
    });

    if (modes.includes(result)) return { mode: result as false | ToolApprovalMode };

    if (
      isRecord(result) &&
      modes.includes(result.mode) &&
      (result.reason === undefined || typeof result.reason === 'string')
    ) {
      return {
        mode: result.mode,
        ...(result.reason ? { reason: result.reason } : {}),
      };
    }

    logger.error(
      { tool: tool.slug, agent: agent.slug, result },
      `[frogbot] Tool '${tool.slug}' approval returned an invalid value; the call needs approval.`,
    );
  } catch (error) {
    logger.error(
      { err: error, tool: tool.slug, agent: agent.slug },
      `[frogbot] Tool '${tool.slug}' approval threw; the call needs approval.`,
    );
  }

  return { mode: 'required' };
}

/** The grant a person's "allow for this chat" would store for this call. */
export function toolGrant({
  tool,
  verdict,
}: {
  tool: string;
  verdict?: ToolCallVerdict;
}): ToolGrant {
  const key = verdict?.decision === 'ask' ? verdict.grantKey : undefined;

  return { tool, ...(key === undefined ? {} : { key }) };
}

/** The grant an approval request's `descriptor` offers, when a person may allow it for the chat. */
export function readGrantOffer(descriptor: unknown): ToolGrant | undefined {
  const grant = isRecord(descriptor) ? descriptor.grant : undefined;

  if (!isRecord(grant) || typeof grant.tool !== 'string') return undefined;

  return typeof grant.key === 'string'
    ? { tool: grant.tool, key: grant.key }
    : { tool: grant.tool };
}

/** The mode approving the call switches the chat to, from its approval request's `descriptor`. */
export function readSwitchMode(descriptor: unknown): string | undefined {
  return isRecord(descriptor) && typeof descriptor.switchMode === 'string'
    ? descriptor.switchMode
    : undefined;
}

/** The mode an approval request's `descriptor` says its call was made in. */
export function readApprovalMode(descriptor: unknown): string | undefined {
  return isRecord(descriptor) && typeof descriptor.mode === 'string' ? descriptor.mode : undefined;
}

/** Whether `grants` holds `grant`. */
export function hasToolGrant(grants: readonly ToolGrant[], grant: ToolGrant): boolean {
  return grants.some(({ tool, key }) => tool === grant.tool && key === grant.key);
}

/**
 * Turns a resolved mode and the hooks' verdict into the AI SDK status for this run. A hook's
 * `deny` wins; its `ask` prompts even without a tool approval, and neither auto approve nor
 * `allow` settles it; its `allow` settles a tool's `ask`, never `required`. A chat grant settles
 * any `ask`, never `required`.
 */
export function toApprovalStatus({
  mode,
  reason,
  verdict = {},
  autoApprove,
  granted = false,
  canAsk,
}: ResolvedToolApproval & {
  verdict?: ToolCallVerdict;
  autoApprove: boolean;
  /** A person allowed this call's grant for the chat. Never set for a call offering a mode switch. */
  granted?: boolean;
  canAsk: boolean;
}): Exclude<ToolApprovalStatus, string | undefined> {
  if (verdict.decision === 'deny') return { type: 'denied', reason: verdict.reason ?? HOOK_DENIED };

  const hookAsks = verdict.decision === 'ask';

  if (mode === false && !hookAsks) return { type: 'not-applicable' };

  if (mode === 'ask' && !hookAsks && (autoApprove || verdict.decision === 'allow')) {
    return { type: 'approved' };
  }

  if (mode !== 'required' && granted) return { type: 'approved' };

  if (!canAsk) return { type: 'denied', reason: NOT_APPROVABLE };

  const shown = hookAsks ? (verdict.reason ?? reason) : reason;

  return { type: 'user-approval', ...(shown ? { reason: shown } : {}) };
}

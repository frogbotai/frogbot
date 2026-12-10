import type { ToolApprovalStatus } from 'ai';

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
 * A person's "allow for this chat": later calls of `tool` that would ask run unasked in that
 * chat. Stored on the chat; never settles `required`.
 */
export type ToolGrant = { tool: string };

/**
 * What a call's approval request carries as its `descriptor`: the input `beforeToolCall` left,
 * which runs when the person approves, and the grant a person may allow for the whole chat. The
 * AI SDK stores it with the part and never sends it to the model.
 */
export type ToolApprovalDescriptor = { input?: unknown; grant?: ToolGrant };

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

/** The grant an approval request's `descriptor` offers, when a person may allow it for the chat. */
export function readGrantOffer(descriptor: unknown): ToolGrant | undefined {
  const grant = isRecord(descriptor) ? descriptor.grant : undefined;

  return isRecord(grant) && typeof grant.tool === 'string' ? { tool: grant.tool } : undefined;
}

/** Whether `grants` holds `grant`. */
export function hasToolGrant(grants: readonly ToolGrant[], grant: ToolGrant): boolean {
  return grants.some(({ tool }) => tool === grant.tool);
}

/**
 * Turns a resolved mode into the AI SDK status for this run. Auto approve and a chat grant settle
 * `ask`, never `required`.
 */
export function toApprovalStatus({
  mode,
  reason,
  autoApprove,
  granted = false,
  canAsk,
}: ResolvedToolApproval & {
  autoApprove: boolean;
  /** A person allowed this tool for the chat. */
  granted?: boolean;
  canAsk: boolean;
}): Exclude<ToolApprovalStatus, string | undefined> {
  if (mode === false) return { type: 'not-applicable' };

  if (mode === 'ask' && (autoApprove || granted)) return { type: 'approved' };

  if (!canAsk) return { type: 'denied', reason: NOT_APPROVABLE };

  return { type: 'user-approval', ...(reason ? { reason } : {}) };
}

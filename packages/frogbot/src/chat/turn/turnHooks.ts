import type { UIMessage } from 'ai';

import type { AgentHooks, HookBase } from '../../agents/toolHooks.js';
import type { Logger } from '../../frogbot.js';

/** What the turn hooks get. `turnId` is the reply message's ID, the same across approvals. */
export type TurnHookArgs = HookBase & { chat: NonNullable<HookBase['chat']>; turnId: string };

/** How a turn ended: `awaiting` when it waits for a person, `stopped` when it was stopped. */
export type TurnOutcome = 'completed' | 'awaiting' | 'failed' | 'stopped';

/**
 * Runs once when a turn starts, not again when it resumes after an approval. `{ context }` is
 * stored with the turn and sent with it on every run, resumes included. A hook that throws fails
 * the turn.
 */
export type BeforeTurnHook = (
  args: TurnHookArgs,
) => { context?: string } | void | Promise<{ context?: string } | void>;

/** Runs after the turn's reply is saved. Errors are logged and never reach the person. */
export type AfterTurnHook = (
  args: TurnHookArgs & { message?: UIMessage; outcome: TurnOutcome },
) => void | Promise<void>;

/** Runs every `beforeTurn` hook in order and returns the contexts they added. */
export async function runBeforeTurn({
  hooks,
  args,
}: {
  hooks: AgentHooks | undefined;
  args: TurnHookArgs;
}): Promise<string[]> {
  const contexts: string[] = [];

  for (const hook of hooks?.beforeTurn ?? []) {
    const context = (await hook(args))?.context;

    if (typeof context === 'string' && context.trim()) contexts.push(context);
  }

  return contexts;
}

/** Runs every `afterTurn` hook in order, logging any that throws. */
export async function runAfterTurn({
  hooks,
  args,
  logger,
}: {
  hooks: AgentHooks | undefined;
  args: Parameters<AfterTurnHook>[0];
  logger: Pick<Logger, 'error'>;
}): Promise<void> {
  for (const hook of hooks?.afterTurn ?? []) {
    try {
      await hook(args);
    } catch (error) {
      logger.error(
        { err: error, agent: args.agent.slug, chat: args.chat.id },
        '[frogbot] An afterTurn hook threw.',
      );
    }
  }
}

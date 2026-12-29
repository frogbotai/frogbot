import type { AgentInstance, AgentSelection } from '../../agents/types.js';
import type { DocID } from '../../collections/config/types.js';
import type { FrogBotSanitizedConfig } from '../../config/sanitized.js';
import { frogbotError } from '../../errors/catalog.js';
import { isFrogBotError } from '../../errors/isFrogBotError.js';
import type { FrogBot } from '../../frogbot.js';
import type { FrogBotRequest } from '../../types/request.js';
import { isRecord } from '../../utilities/isRecord.js';
import { actorFromRequest, canRunLater } from './actor.js';
import { findGoverningSelection } from './selection.js';
import { claimTurn, releaseTurn, requestStop } from './state.js';
import type { StreamTurnProps, TurnEnd, TurnStream } from './streamTurn.js';
import { streamTurn } from './streamTurn.js';
import type { ClientToolsOption, TurnActor, TurnClaim } from './types.js';

export const TURN_TASK_SLUG = 'frogbot-run-turn';
export const TURN_QUEUE = 'frogbot';

/**
 * A job turn's input: everything its runner needs to rebuild the turn, and nothing a request
 * carries for the client, such as headers, cookies or tokens.
 */
export type TurnJobInput = {
  chatId: DocID;
  agent: string;
  /** The claim's `attempt`. A runner whose `turnId` is no longer the chat's turn writes nothing. */
  turnId: string;
  user: { collection: string; id: DocID } | null;
  overrideAccess: boolean;
  locale?: string;
  context: Record<string, unknown>;
  selection: AgentSelection;
  clientTools?: ClientToolsOption;
  autoApprove?: boolean;
  remember?: false;
};

/** How a job turn ended, as its job's output. `superseded`: another turn held the chat. */
export type TurnJobOutcome = TurnEnd | 'superseded';

/** What only the process that started a job turn can hand its runner. */
export type TurnJobLocal = Pick<StreamTurnProps, 'strictAttachments' | 'onError'>;

type Waiter = TurnJobLocal & {
  resolve: (turn: TurnStream) => void;
  reject: (error: unknown) => void;
};

const waiters = new Map<string, Waiter>();

/** Whether `agent`'s turns run as jobs: its own `turn.job`, else the app's `ai.turn.job`. */
export function isJobTurn({
  agent,
  config,
}: {
  agent: AgentInstance;
  config: Pick<FrogBotSanitizedConfig, 'ai'>;
}): boolean {
  return agent.config.turn?.job ?? config.ai?.turn?.job ?? false;
}

/**
 * Runs a claimed turn on its agent's host: inline in this process, or as a `frogbot-run-turn` job
 * started at once in this process. Either way the caller gets the same `TurnStream`. A user a job
 * can't rebuild from their record, such as one signed in by a custom auth strategy, runs inline. A job turn's
 * `abortSignal` stops it with `requestStop`, as a Stop from any instance does.
 */
export async function hostTurn(props: StreamTurnProps): Promise<TurnStream> {
  if (
    !isJobTurn({ agent: props.agent, config: props.req.frogbot.config }) ||
    !canRunLater(props.req)
  ) {
    return streamTurn(props);
  }

  const { req, agent, claim, abortSignal } = props;
  let input: TurnJobInput;

  try {
    input = {
      chatId: claim.chatId,
      agent: agent.slug,
      turnId: claim.attempt,
      user: actorFromRequest(req).user,
      overrideAccess: props.overrideAccess === true,
      ...(typeof req.locale === 'string' ? { locale: req.locale } : {}),
      context: serializableContext(req.context),
      selection: props.selection,
      ...(props.clientTools ? { clientTools: props.clientTools } : {}),
      ...(props.autoApprove === undefined ? {} : { autoApprove: props.autoApprove }),
      ...(props.remember === false ? { remember: false as const } : {}),
    };
  } catch (error) {
    await releaseTurn({ req, claim, state: 'idle' });

    throw error;
  }

  const started = new Promise<TurnStream>((resolve, reject) => {
    waiters.set(claim.attempt, {
      resolve,
      reject,
      strictAttachments: props.strictAttachments,
      onError: props.onError,
    });
  });

  void started.catch(() => {});

  await startTurnJob({ req, input, claim });

  const turn = await started;

  if (abortSignal) stopOnAbort({ req, claim, abortSignal, ended: turn.ended });

  return turn;
}

/** Whether `hostTurn` failed only because another runner took the turn's job, which runs it. */
export function isRunningElsewhere(error: unknown): boolean {
  return isFrogBotError(error) && error.code === 'turn.running-elsewhere';
}

/**
 * Claims an idle chat's turn and runs it as a job, with no request: for code that starts a turn on
 * its own, such as a thread an agent opens. Resolves once the job is queued and started, with the
 * turn's id and the job's id; the job's output says how the turn ended. `undefined` when another
 * turn holds the chat.
 */
export async function queueTurn({
  frogbot,
  chatId,
  agent,
  actor,
}: {
  frogbot: FrogBot;
  chatId: DocID;
  agent: AgentInstance;
  actor: TurnActor;
}): Promise<{ turnId: string; jobId: DocID } | undefined> {
  const req = await frogbot.createRequest({});
  const claim = await claimTurn({ req, chatId, from: 'idle' });

  if (!claim) return undefined;

  let selection: AgentSelection;

  try {
    selection = await findGoverningSelection({ req, chatId });
  } catch (error) {
    await releaseTurn({ req, claim, state: 'idle' });

    throw error;
  }

  const jobId = await startTurnJob({
    req,
    claim,
    input: {
      chatId,
      agent: agent.slug,
      turnId: claim.attempt,
      user: actor.user,
      overrideAccess: false,
      context: {},
      selection,
    },
  });

  return { turnId: claim.attempt, jobId };
}

/** The waiter a job turn's runner hands its stream to, when its job started in this process. */
export function takeTurnWaiter(turnId: string): Waiter | undefined {
  const waiter = waiters.get(turnId);

  waiters.delete(turnId);

  return waiter;
}

async function startTurnJob({
  req,
  input,
  claim,
}: {
  req: FrogBotRequest;
  input: TurnJobInput;
  claim: TurnClaim;
}): Promise<DocID> {
  const notStarted = async (error: unknown) => {
    const waiter = takeTurnWaiter(claim.attempt);

    await releaseTurn({ req, claim, state: 'idle' }).catch((releaseError: unknown) => {
      req.frogbot.logger.error(
        { err: releaseError, chatId: claim.chatId },
        '[frogbot] Failed to release a turn whose job did not start.',
      );
    });

    if (waiter) waiter.reject(error);
    else {
      req.frogbot.logger.error(
        { err: error, chatId: claim.chatId },
        '[frogbot] A turn job did not start.',
      );
    }
  };

  let jobId: DocID;

  try {
    jobId = (
      await req.frogbot.jobs.queue({
        task: TURN_TASK_SLUG,
        queue: TURN_QUEUE,
        input,
        overrideAccess: true,
        req,
      })
    ).id;
  } catch (error) {
    await notStarted(error);

    throw error;
  }

  void req.frogbot.jobs.runByID({ id: jobId, overrideAccess: true }).then(async () => {
    if (!waiters.has(claim.attempt)) return;

    if (await cancelUnclaimedJob({ req, jobId })) {
      await notStarted(frogbotError('turn.not-started', { data: { jobId } }));

      return;
    }

    takeTurnWaiter(claim.attempt)?.reject(
      frogbotError('turn.running-elsewhere', {
        data: { chatId: claim.chatId, turnId: claim.attempt, jobId },
      }),
    );
  }, notStarted);

  return jobId;
}

async function cancelUnclaimedJob({
  req,
  jobId,
}: {
  req: FrogBotRequest;
  jobId: DocID;
}): Promise<boolean> {
  const now = new Date().toISOString();

  const { docs } = await req.frogbot.delete({
    collection: 'payload-jobs',
    where: {
      and: [
        { id: { equals: jobId } },
        { completedAt: { exists: false } },
        { or: [{ processingUntil: { exists: false } }, { processingUntil: { less_than: now } }] },
      ],
    },
    req,
    overrideAccess: true,
  });

  return docs.length > 0;
}

function stopOnAbort({
  req,
  claim,
  abortSignal,
  ended,
}: {
  req: FrogBotRequest;
  claim: TurnClaim;
  abortSignal: AbortSignal;
  ended: Promise<unknown>;
}) {
  const stop = () => {
    void requestStop({ req, chatId: claim.chatId, turnId: claim.attempt }).catch(
      (error: unknown) => {
        req.frogbot.logger.error({ err: error }, '[frogbot] Failed to stop a job turn.');
      },
    );
  };

  if (abortSignal.aborted) {
    stop();

    return;
  }

  abortSignal.addEventListener('abort', stop, { once: true });
  void ended.finally(() => abortSignal.removeEventListener('abort', stop));
}

function serializableContext(context: FrogBotRequest['context']): Record<string, unknown> {
  for (const [key, value] of Object.entries(context)) {
    if (value !== undefined && !isJSONValue(value)) {
      throw frogbotError('turn.context-not-serializable', {
        detail: `\`req.context.${key}\` can't be saved as JSON, so a job turn can't carry it.`,
        data: { key },
      });
    }
  }

  return { ...context };
}

function isJSONValue(value: unknown): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;

  if (typeof value === 'number') return Number.isFinite(value);

  if (Array.isArray(value)) return value.every(isJSONValue);

  if (!isRecord(value)) return false;

  const prototype: unknown = Object.getPrototypeOf(value);

  return (
    (prototype === Object.prototype || prototype === null) &&
    Object.values(value).every((entry) => entry === undefined || isJSONValue(entry))
  );
}

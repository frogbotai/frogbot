import { randomUUID } from 'node:crypto';

import type { AgentInstance, AgentSelection } from '../../agents/types.js';
import type { DocID } from '../../collections/config/types.js';
import type { FrogBotSanitizedConfig } from '../../config/sanitized.js';
import { compareAndSet } from '../../database/compareAndSet.js';
import { frogbotError } from '../../errors/catalog.js';
import type { FrogBotError } from '../../errors/FrogBotError.js';
import { isFrogBotError } from '../../errors/isFrogBotError.js';
import { FROGBOT_QUEUE } from '../../jobs/autoRun.js';
import { holdsLease } from '../../jobs/stop.js';
import { withoutWake } from '../../jobs/wake.js';
import { toPayloadRequest } from '../../seams/request.js';
import type { FrogBotRequest } from '../../types/request.js';
import { isRecord } from '../../utilities/isRecord.js';
import { actorFromRequest, canRunLater } from './actor.js';
import { isDraining } from './drain.js';
import { handOverTurn, releaseTurn, requestStop, TURN_LEASE_DURATION } from './state.js';
import type { StreamTurnProps, TurnEnd, TurnStream } from './streamTurn.js';
import { streamTurn } from './streamTurn.js';
import type { ClientToolsOption, TurnClaim } from './types.js';

export const TURN_TASK_SLUG = 'frogbot-run-turn';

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
  /** Set on a turn resumed after its server went away, with the `turnId` it continues. */
  resume?: { from: string };
};

/**
 * How a job turn ended, as its job's output. `superseded`: another turn, or another run of the same
 * job, held the chat, so this run wrote nothing.
 */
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
 * Whether this request's turn on `agent` runs as a job. It runs in the request instead when the
 * agent's turns don't run as jobs, when a custom auth strategy signed the user in (a job rebuilds
 * the user from their record, which would lose the strategy's limits), or when `req` is inside a
 * database transaction, whose rows a job's runner can't see until it commits.
 */
export async function runsAsJob({
  agent,
  req,
}: {
  agent: AgentInstance;
  req: FrogBotRequest;
}): Promise<boolean> {
  return (
    isJobTurn({ agent, config: req.frogbot.config }) &&
    canRunLater(req) &&
    (await req.transactionID) === undefined
  );
}

/**
 * Runs a claimed turn on its agent's host: inline in this process, or as a `frogbot-run-turn` job
 * started at once in this process, as {@link runsAsJob} decides. Either way the caller gets the same
 * `TurnStream`. A job turn's `abortSignal` stops it with `requestStop`, as a Stop from any instance
 * does.
 */
export async function hostTurn(props: StreamTurnProps): Promise<TurnStream> {
  if (!(await runsAsJob({ agent: props.agent, req: props.req }))) return streamTurn(props);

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
    await releaseTurn({ req, claim, state: 'idle', outcome: 'failed' });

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
export function isRunningElsewhere(error: unknown): error is FrogBotError {
  return isFrogBotError(error) && error.code === 'turn.running-elsewhere';
}

/** The `running` answer for a turn another runner took, with its `turnId`: `undefined` for any other error. */
export function runningElsewhere(
  error: unknown,
): { status: 'running'; turnId: string } | undefined {
  if (!isRunningElsewhere(error)) return undefined;

  const turnId = isRecord(error.data) ? error.data.turnId : undefined;

  return typeof turnId === 'string' ? { status: 'running', turnId } : undefined;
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
}): Promise<void> {
  const notStarted = async (error: unknown) => {
    const waiter = takeTurnWaiter(claim.attempt);

    await releaseTurn({ req, claim, state: 'idle', outcome: 'failed' }).catch(
      (releaseError: unknown) => {
        req.frogbot.logger.error(
          { err: releaseError, chatId: claim.chatId },
          '[frogbot] Failed to release a turn whose job did not start.',
        );
      },
    );

    if (waiter) waiter.reject(error);
    else logNotStarted({ req, claim, error });
  };

  try {
    const jobId = await queueTurnJob({ req, input });

    if (isDraining()) {
      await handOverTurn({ req, claim, job: jobId });

      takeTurnWaiter(claim.attempt)?.reject(
        frogbotError('turn.running-elsewhere', {
          data: { chatId: claim.chatId, turnId: claim.attempt, jobId },
        }),
      );
    } else {
      runTurnJob({ req, claim, jobId, notStarted });
    }
  } catch (error) {
    await notStarted(error);

    throw error;
  }
}

/** Queues the job turn `input` without waking a runner for it: {@link runTurnJob} starts it. */
export async function queueTurnJob({
  req,
  input,
}: {
  req: FrogBotRequest;
  input: TurnJobInput;
}): Promise<DocID> {
  const job = await withoutWake(() =>
    req.frogbot.jobs.queue({
      task: TURN_TASK_SLUG,
      queue: FROGBOT_QUEUE,
      input,
      overrideAccess: true,
      req,
    }),
  );

  return job.id;
}

/**
 * Starts the queued job `jobId` of `claim`'s turn in this process, without waiting for it. By
 * default a job that doesn't start is only logged, and the turn resumes once its lease runs out.
 */
export function runTurnJob({
  req,
  claim,
  jobId,
  notStarted = (error) => {
    logNotStarted({ req, claim, error });

    return Promise.resolve();
  },
}: {
  req: FrogBotRequest;
  claim: TurnClaim;
  jobId: DocID;
  notStarted?: (error: unknown) => Promise<void>;
}): void {
  void req.frogbot.jobs
    .runByID({ id: jobId, overrideAccess: true })
    .then(() => settleUnstarted({ req, claim, jobId, notStarted }))
    .catch(notStarted);
}

function logNotStarted({
  req,
  claim,
  error,
}: {
  req: FrogBotRequest;
  claim: TurnClaim;
  error: unknown;
}): void {
  req.frogbot.logger.error(
    { err: error, chatId: claim.chatId },
    '[frogbot] A turn job did not start.',
  );
}

async function settleUnstarted({
  req,
  claim,
  jobId,
  notStarted,
}: {
  req: FrogBotRequest;
  claim: TurnClaim;
  jobId: DocID;
  notStarted: (error: unknown) => Promise<void>;
}): Promise<void> {
  const payload = toPayloadRequest(req).payload;
  const jobReq = await req.frogbot.createRequest({});

  for (let look = 0; look < 2 && waiters.has(claim.attempt); look++) {
    const job = (await jobReq.frogbot.findByID({
      collection: 'payload-jobs',
      id: jobId,
      depth: 0,
      disableErrors: true,
      req: jobReq,
      overrideAccess: true,
    })) as TurnJobDocument | null;

    if (!job || job.completedAt || job.hasError) break;

    if (isLive(job.processingUntil)) {
      if (job.processingToken && holdsLease({ payload, token: job.processingToken })) return;

      break;
    }

    if (await cancelUnclaimedJob({ req: jobReq, jobId })) {
      await notStarted(frogbotError('turn.not-started', { data: { jobId } }));

      return;
    }
  }

  takeTurnWaiter(claim.attempt)?.reject(
    frogbotError('turn.running-elsewhere', {
      data: { chatId: claim.chatId, turnId: claim.attempt, jobId },
    }),
  );
}

type TurnJobDocument = {
  completedAt?: string | null;
  hasError?: boolean | null;
  processingUntil?: string | null;
  processingToken?: string | null;
};

async function cancelUnclaimedJob({
  req,
  jobId,
}: {
  req: FrogBotRequest;
  jobId: DocID;
}): Promise<boolean> {
  const now = new Date();

  const held = await compareAndSet({
    req,
    collection: 'payload-jobs',
    where: {
      and: [
        { id: { equals: jobId } },
        { completedAt: { exists: false } },
        { hasError: { not_equals: true } },
        {
          or: [
            { processingUntil: { exists: false } },
            { processingUntil: { less_than_equal: now.toISOString() } },
          ],
        },
      ],
    },
    data: {
      processingToken: randomUUID(),
      processingUntil: new Date(now.getTime() + TURN_LEASE_DURATION).toISOString(),
    },
  });

  if (!held) return false;

  await req.frogbot.jobs.cancelByID({ id: jobId, req, overrideAccess: true });

  return true;
}

function isLive(value: string | null | undefined): boolean {
  return Boolean(value) && new Date(value!).getTime() > Date.now();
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

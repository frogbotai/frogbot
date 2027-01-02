import { randomUUID } from 'node:crypto';

import { generateId } from 'ai';
import type { JobsConfig, TaskConfig } from 'payload';

import type { AgentInstance } from '../../agents/types.js';
import type { DocID } from '../../collections/config/types.js';
import { compareAndSet } from '../../database/compareAndSet.js';
import { getFrogBotInstance } from '../../instanceRegistry.js';
import { FROGBOT_QUEUE } from '../../jobs/autoRun.js';
import { isClientTool } from '../../tools/types.js';
import type { Where } from '../../types/payload.js';
import type { FrogBotRequest } from '../../types/request.js';
import { CHAT_TURNS_SLUG } from '../collections/turns.js';
import { requestForTurnJob } from './actor.js';
import { isDraining } from './drain.js';
import { appendTurnEvents, findLoggedTurn, readTurnLog, truncateTurnLog } from './events.js';
import type { TurnJobInput } from './hostTurn.js';
import { queueTurnJob, runTurnJob, TURN_TASK_SLUG } from './hostTurn.js';
import { findTurnMessage, hasPendingParts, persistTurnMessage } from './messages.js';
import { promoteQueuedMessage } from './queue.js';
import { resumeMessage } from './resumeMessage.js';
import type { TurnDocument } from './state.js';
import { findTurn, findTurnState, leaseUntil, releaseTurn } from './state.js';
import { recoverThreadResults } from './threadRecovery.js';
import { usesThreads } from './threadWakes.js';
import type { TurnClaim } from './types.js';

/** How many times a job turn resumes before it ends with an error. */
export const MAX_TURN_RESUMES = 10;

export const RESUME_TASK_SLUG = 'frogbot-resume-turns';

type JobDocument = { taskSlug?: string; input?: TurnJobInput };

/**
 * Resumes a job turn whose lease ran out, as when its server went away mid-turn: queues a job that
 * continues it and claims it with a new `attempt`. A turn someone stopped has `ended` instead.
 * `lost` when another runner claimed it first or someone just stopped it, `postponed` when the job
 * couldn't be queued, which leaves the turn for the next sweep, and `unavailable` when its job is
 * gone.
 */
export async function resumeTurn({
  req,
  turn,
}: {
  req: FrogBotRequest;
  turn: TurnDocument;
}): Promise<'claimed' | 'lost' | 'postponed' | 'ended' | 'unavailable'> {
  if (turn.stopRequestedAt) return endStoppedTurn({ req, turn });

  const jobReq = await req.frogbot.createRequest({});
  const input = await findTurnInput({ req: jobReq, turn });

  if (!input || !turn.attempt) return 'unavailable';

  const attempt = randomUUID();
  let jobId: DocID;

  try {
    jobId = await queueTurnJob({
      req: jobReq,
      input: {
        ...input,
        turnId: attempt,
        resume: { from: await findCutTurn({ req: jobReq, turn, input }) },
      },
    });
  } catch (error) {
    req.frogbot.logger.error(
      { err: error, chatId: turn.id },
      '[frogbot] Failed to queue a resumed turn. It is tried again within a minute.',
    );

    return 'postponed';
  }

  const claim = await claimCutTurn({
    req: jobReq,
    turn,
    input,
    attempt,
    where: { stopRequestedAt: { exists: false } },
    data: {
      resumes: (turn.resumes ?? 0) + 1,
      resumedFrom: [...(turn.resumedFrom ?? []), turn.attempt],
    },
  });

  if (!claim) {
    await jobReq.frogbot.delete({
      collection: 'payload-jobs',
      id: jobId,
      req: jobReq,
      overrideAccess: true,
    });

    return 'lost';
  }

  runTurnJob({ req: jobReq, claim, jobId });

  return 'claimed';
}

/**
 * Ends a stopped job turn nobody runs: saves what it did, with every cut-off call interrupted, and
 * makes no model call.
 */
export async function endStoppedTurn({
  req,
  turn,
}: {
  req: FrogBotRequest;
  turn: TurnDocument;
}): Promise<'ended' | 'lost' | 'unavailable'> {
  const jobReq = await req.frogbot.createRequest({});
  const input = await findTurnInput({ req: jobReq, turn });
  const agent = input && req.frogbot.agents[input.agent];

  if (!agent) return 'unavailable';

  const from = await findCutTurn({ req: jobReq, turn, input });
  const claim = await claimCutTurn({ req: jobReq, turn, input, attempt: randomUUID() });

  if (!claim) return 'lost';

  await prepareResume({
    req: (await requestForTurnJob({ frogbot: req.frogbot, input })) ?? jobReq,
    agent,
    claim,
    from,
    stopped: true,
  });

  if (await releaseTurn({ req: jobReq, claim, state: 'idle', outcome: 'stopped' })) {
    await promoteQueuedMessage({
      req: jobReq,
      chatId: claim.chatId,
      after: turn.stopRequestedAt ?? new Date().toISOString(),
    });
  }

  return 'ended';
}

async function findTurnInput({
  req,
  turn,
}: {
  req: FrogBotRequest;
  turn: TurnDocument;
}): Promise<TurnJobInput | undefined> {
  if (!turn.job) return undefined;

  const job = (await req.frogbot.findByID({
    collection: 'payload-jobs',
    id: turn.job,
    depth: 0,
    disableErrors: true,
    req,
    overrideAccess: true,
  })) as JobDocument | null;

  return job?.taskSlug === TURN_TASK_SLUG ? job.input : undefined;
}

async function findCutTurn({
  req,
  turn,
  input,
}: {
  req: FrogBotRequest;
  turn: TurnDocument;
  input: TurnJobInput;
}): Promise<string> {
  const logged = await findLoggedTurn({
    req,
    chatId: turn.id,
    turnIds: [turn.attempt ?? undefined, input.turnId, input.resume?.from],
  });

  return logged ?? turn.attempt ?? input.turnId;
}

async function claimCutTurn({
  req,
  turn,
  input,
  attempt,
  where,
  data,
}: {
  req: FrogBotRequest;
  turn: TurnDocument;
  input: TurnJobInput;
  attempt: string;
  where?: Where;
  data?: Record<string, unknown>;
}): Promise<TurnClaim | undefined> {
  const claimed = await compareAndSet({
    req,
    collection: CHAT_TURNS_SLUG,
    where: {
      and: [
        { id: { equals: turn.id } },
        { state: { equals: 'running' } },
        { attempt: { equals: turn.attempt } },
        { leaseUntil: { less_than: new Date().toISOString() } },
        ...(where ? [where] : []),
      ],
    },
    data: { ...data, attempt, leaseUntil: leaseUntil() },
  });

  return claimed ? { chatId: input.chatId, attempt } : undefined;
}

/**
 * Readies the reply a resumed job turn continues: saves what the cut-off turn did, and repairs its
 * log so a replay shows the reply once. `continue` when the turn goes on, `fresh` when it goes on
 * but nothing ran before, as for a turn a draining server queued, so it gets no restart note,
 * `awaiting` when it waits on a person, and `limit` when it resumed too often and ends.
 */
export async function prepareResume({
  req,
  agent,
  claim,
  from,
  stopped = false,
}: {
  req: FrogBotRequest;
  agent: AgentInstance;
  claim: TurnClaim;
  from: string;
  /** Someone stopped the turn: every cut-off call reads as interrupted. */
  stopped?: boolean;
}): Promise<'continue' | 'fresh' | 'awaiting' | 'limit'> {
  const turn = await findTurn({ req, chatId: claim.chatId });
  const limit = (turn?.resumes ?? 0) > MAX_TURN_RESUMES;
  const stored = await findTurnMessage({ req, chatId: claim.chatId });
  const log = await readTurnLog({ req, chatId: claim.chatId, turnId: from });
  const started = turn?.startedCalls ?? [];
  const messageId = log?.messageId ?? stored?.id ?? (started.length > 0 ? generateId() : undefined);

  const goOn = log || started.length > 0 ? 'continue' : 'fresh';

  if (!messageId) return limit ? 'limit' : goOn;

  const tools = new Map((agent.config.tools ?? []).map((tool) => [tool.slug, tool]));
  const chunks = (log?.batches ?? []).flatMap(({ chunks }) => chunks);
  const message = stored?.id === messageId ? stored : undefined;

  const resumed = await resumeMessage({
    message: message && { id: message.id, role: message.role, parts: message.parts },
    messageId,
    chunks,
    started,
    interruptAll: limit || stopped,
    toolKind: (name) => {
      const tool = tools.get(name);

      if (!tool) return 'server';
      if (isClientTool(tool)) return 'client';

      return tool.resumable === true && !tool.approval ? 'resumable' : 'server';
    },
  });

  if (log && resumed.logBehind) {
    await truncateTurnLog({ req, chatId: claim.chatId, messageId });
  } else if (log && !resumed.keepsCut) {
    const lastFinish = log.batches.findLast(({ chunks }) =>
      chunks.some(({ type }) => type === 'finish-step'),
    );

    if (lastFinish || !resumed.message) {
      await truncateTurnLog({ req, chatId: claim.chatId, messageId, after: lastFinish?.seq });
    }
  }

  if (resumed.message) {
    await persistTurnMessage({
      req,
      chatId: claim.chatId,
      message: resumed.message,
      ...(message ? {} : { createdAt: new Date().toISOString() }),
    });
  }

  if (log && resumed.repairs.length > 0) {
    await appendTurnEvents({ req, chatId: claim.chatId, messageId, chunks: resumed.repairs });
  }

  if (limit) return 'limit';

  return resumed.message && hasPendingParts(resumed.message) ? 'awaiting' : goOn;
}

/**
 * Adds `frogbot-resume-turns`, which every minute resumes the job turns whose server went away
 * without anyone opening their chat, and delivers the thread results that server left behind.
 */
export function withResumeTask<T extends JobsConfig>(jobs: T): T {
  if (jobs.tasks?.some((task) => task.slug === RESUME_TASK_SLUG)) {
    throw new Error(`[frogbot] Job task slug '${RESUME_TASK_SLUG}' is reserved for job turns.`);
  }

  const task: TaskConfig<{ input: Record<string, never>; output: { resumed: number } }> = {
    slug: RESUME_TASK_SLUG,
    interfaceName: 'TaskFrogBotResumeTurns',
    retries: 0,
    schedule: [{ cron: '* * * * *', queue: FROGBOT_QUEUE }],
    handler: async ({ req: jobReq }) => {
      const frogbot = getFrogBotInstance(jobReq.payload);

      if (!frogbot) throw new Error('[frogbot] Resuming turns requires an initialized FrogBot.');

      return { output: { resumed: await resumeExpiredTurns(await frogbot.createRequest({})) } };
    },
  };

  return { ...jobs, tasks: [...(jobs.tasks ?? []), task] };
}

/**
 * Resumes every job turn whose lease ran out and delivers the thread results left behind, unless this
 * process is draining. When an agent has `coordinator`, it also ends any other turn whose lease ran out, so
 * its chat can read them. Returns how many chats it moved on.
 */
export async function resumeExpiredTurns(req: FrogBotRequest): Promise<number> {
  if (isDraining()) return 0;

  const { docs } = await req.frogbot.find({
    collection: CHAT_TURNS_SLUG,
    where: {
      and: [
        { state: { equals: 'running' } },
        { leaseUntil: { less_than: new Date().toISOString() } },
      ],
    },
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });

  const endOthers = usesThreads(req.frogbot.config);
  let resumed = 0;

  for (const turn of docs as TurnDocument[]) {
    if (!turn.job && !endOthers) continue;

    try {
      if (!turn.job) {
        await findTurnState({ req, chatId: turn.id });
        continue;
      }

      const result = await resumeTurn({ req, turn });

      if (result === 'claimed') resumed++;
      if (result === 'unavailable') await findTurnState({ req, chatId: turn.id });
    } catch (error) {
      req.frogbot.logger.error(
        { err: error, chatId: turn.id },
        '[frogbot] Failed to resume a turn.',
      );
    }
  }

  return resumed + (await recoverThreadResults(req));
}

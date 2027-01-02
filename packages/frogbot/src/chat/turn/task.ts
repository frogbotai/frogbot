import type { UIMessageChunk } from 'ai';
import { generateId } from 'ai';
import type { Job, JobsConfig, Payload, TaskConfig } from 'payload';

import type { DocID } from '../../collections/config/types.js';
import { frogbotError } from '../../errors/catalog.js';
import type { FrogBotError } from '../../errors/FrogBotError.js';
import { isFrogBotError } from '../../errors/isFrogBotError.js';
import { getFrogBotInstance } from '../../instanceRegistry.js';
import { dropLeases } from '../../jobs/stop.js';
import type { FrogBotRequest } from '../../types/request.js';
import { requestForTurnJob } from './actor.js';
import { wasHandedOver } from './drain.js';
import { openTurnEventLog, readTurnLog } from './events.js';
import type { TurnJobInput, TurnJobOutcome } from './hostTurn.js';
import { takeTurnWaiter, TURN_TASK_SLUG } from './hostTurn.js';
import { loadChatHistory } from './messages.js';
import { releaseIdleTurn } from './releaseIdleTurn.js';
import { prepareResume, withResumeTask } from './resume.js';
import {
  findStopRequestedAt,
  isCurrentClaim,
  isJobNeeded,
  markTurnJob,
  releaseTurn,
  takeOverTurn,
} from './state.js';
import { streamTurn, TURN_ERROR_MESSAGE } from './streamTurn.js';
import type { TurnClaim } from './types.js';

type TurnTask = {
  input: TurnJobInput;
  output: { outcome: TurnJobOutcome };
};

/** Adds `frogbot-run-turn`, which runs one job turn. It never retries: the turn lease decides. */
export function resolveTurnTask<T extends JobsConfig>(jobs: T): T {
  if (jobs.tasks?.some((task) => task.slug === TURN_TASK_SLUG)) {
    throw new Error(`[frogbot] Job task slug '${TURN_TASK_SLUG}' is reserved for job turns.`);
  }

  const handler: TaskConfig<TurnTask>['handler'] = async ({ input, job, req: jobReq }) => {
    const waiter = takeTurnWaiter(input.turnId);
    const frogbot = getFrogBotInstance(jobReq.payload);

    if (!frogbot) throw new Error('[frogbot] The turn task requires an initialized FrogBot.');

    const token = job.processingToken;
    const claim = { chatId: input.chatId, attempt: input.turnId };
    let base: FrogBotRequest | undefined;
    let superseded: FrogBotError | undefined;

    try {
      base = await frogbot.createRequest({});
      superseded = await findSuperseded({ req: base, claim, job: job.id });
    } catch (error) {
      if (waiter && base) await releaseTurn({ req: base, claim, state: 'idle' }).catch(() => {});

      waiter?.reject(error);

      throw error;
    }

    if (superseded) {
      waiter?.reject(superseded);
      await keepNeededJob({ req: base, claim, job: job.id });

      return { output: { outcome: 'superseded' } };
    }

    let streaming = false;
    let outcome: TurnJobOutcome;

    try {
      const agent = frogbot.agents[input.agent];

      if (!agent) throw new Error(`[frogbot] Agent '${input.agent}' is no longer configured.`);

      const req = await requestForTurnJob({ frogbot, input });

      if (!req) throw frogbotError('turn.actor-not-found', { data: { user: input.user } });

      const stopped = !waiter && Boolean(await findStopRequestedAt({ req: base, claim }));
      const resumed = input.resume
        ? await prepareResume({ req, agent, claim, from: input.resume.from, stopped })
        : 'fresh';

      if (stopped) {
        await releaseIdleTurn({ req: base, claim, outcome: 'stopped' });

        return { output: { outcome: 'stopped' } };
      }

      if (resumed === 'limit') throw frogbotError('turn.resume-limit');

      if (resumed === 'awaiting') {
        await releaseTurn({ req: base, claim, state: 'awaiting' });

        return { output: { outcome: 'awaiting' } };
      }

      streaming = true;

      const turn = await streamTurn({
        req,
        agent,
        claim,
        uiMessages: await loadChatHistory({
          req,
          chatId: claim.chatId,
          tools: agent.aiAgent.tools,
        }),
        selection: input.selection,
        clientTools: input.clientTools,
        overrideAccess: input.overrideAccess,
        autoApprove: input.autoApprove,
        remember: input.remember,
        strictAttachments: waiter?.strictAttachments,
        onError: waiter?.onError,
        ...(resumed === 'continue' ? { resumed: true as const } : {}),
        job: true,
      });

      waiter?.resolve(turn);

      outcome = await turn.ended;
    } catch (error) {
      if (!streaming) await logTurnError({ req: base, claim, error });

      try {
        await releaseIdleTurn({ req: base, claim, outcome: 'failed' });
      } finally {
        if (waiter) {
          waiter.reject(error);
        } else {
          frogbot.logger.error(
            { err: error, chatId: claim.chatId },
            '[frogbot] A job turn failed.',
          );
        }
      }

      return { output: { outcome: 'error' } };
    }

    if (wasHandedOver(input.turnId)) {
      return keepJobForResume({ payload: jobReq.payload, job, token });
    }

    if (outcome === 'interrupted') await keepNeededJob({ req: base, claim, job: job.id });

    return { output: { outcome } };
  };

  const task: TaskConfig<TurnTask> = {
    slug: TURN_TASK_SLUG,
    interfaceName: 'TaskFrogBotRunTurn',
    retries: 0,
    handler,
  };

  return withResumeTask({ ...jobs, tasks: [...(jobs.tasks ?? []), task] });
}

async function findSuperseded({
  req,
  claim,
  job,
}: {
  req: FrogBotRequest;
  claim: TurnClaim;
  job: DocID;
}): Promise<FrogBotError | undefined> {
  if (await isCurrentClaim({ req, claim })) {
    if (await markTurnJob({ req, claim, job })) return undefined;

    return frogbotError('turn.running-elsewhere', {
      data: { chatId: claim.chatId, turnId: claim.attempt, jobId: job },
    });
  }

  if (await takeOverUnstarted({ req, claim, job })) return undefined;

  return frogbotError('turn.in-progress', 'Another turn now holds this chat.');
}

async function takeOverUnstarted({
  req,
  claim,
  job,
}: {
  req: FrogBotRequest;
  claim: TurnClaim;
  job: DocID;
}): Promise<boolean> {
  if (await readTurnLog({ req, chatId: claim.chatId, turnId: claim.attempt })) return false;

  return takeOverTurn({ req, claim, job });
}

function keepJobForResume({
  payload,
  job,
  token,
}: {
  payload: Payload;
  job: Job;
  token: string | null | undefined;
}): never {
  if (token) dropLeases({ payload, tokens: [token] });

  job.processingToken = null;

  throw new Error(`[frogbot] Job ${job.id} handed its turn to another server.`);
}

async function keepNeededJob(props: {
  req: FrogBotRequest;
  claim: TurnClaim;
  job: DocID;
}): Promise<void> {
  if (!(await isJobNeeded(props))) return;

  throw new Error(`[frogbot] The turn of job ${props.job} was cut off. Another run resumes it.`);
}

async function logTurnError({
  req,
  claim,
  error,
}: {
  req: FrogBotRequest;
  claim: TurnClaim;
  error: unknown;
}): Promise<void> {
  try {
    const messageId = generateId();
    const log = await openTurnEventLog({ req, claim, messageId, continues: false });
    const coded = isFrogBotError(error) && error.code !== 'internal';
    const chunks: UIMessageChunk[] = [
      { type: 'data-turn', transient: true, data: { turnId: claim.attempt } },
      { type: 'start', messageId },
      {
        type: 'error',
        errorText: coded ? error.message : TURN_ERROR_MESSAGE,
        ...(coded ? { code: error.code } : {}),
      },
    ];

    await new ReadableStream<UIMessageChunk>({
      start: (controller) => {
        for (const chunk of chunks) controller.enqueue(chunk);

        controller.close();
      },
    })
      .pipeThrough(log.tap())
      .pipeTo(new WritableStream());

    await log.drain();
  } catch (logError) {
    req.frogbot.logger.error({ err: logError }, '[frogbot] Failed to log a job turn error.');
  }
}

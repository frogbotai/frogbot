import { randomUUID } from 'node:crypto';

import {
  FROGBOT_QUEUE,
  frogbotError,
  type FrogBotRequest,
  type GetVideoStatusOpts,
  type ModelId,
  type ToolCtx,
  type WorkflowConfig,
} from 'frogbot';
import { JobCancelledError } from 'payload';

import { mediaFilename, readReferences, saveFile, type SaveTarget } from './files.js';
import type { GenerateVideoInput, MediaFile, VideoJob } from './types.js';

/** The workflow that makes one video and saves it. */
export const VIDEO_WORKFLOW = 'ai-media-video';

/** The queue video jobs run on: FrogBot's runner covers it, and long polls don't hold up `frogbot`. */
export const VIDEO_QUEUE = `${FROGBOT_QUEUE}-ai-media`;

const JOBS = 'payload-jobs';
const CHECK_MS = 1000;
const FIRST_WAIT_MS = 1000;
const MAX_WAIT_MS = 15_000;
const TIMEOUT_MS = 15 * 60 * 1000;

/** What a video job keeps on its row: everything it needs to run in another process. */
export type VideoJobInput = {
  /** The job's public ID, which the tools and the card use. */
  key: string;
  user?: { collection: string; id: number | string };
  /** How the caller signed in, such as an API key, so the paid start is narrowed as their call was. */
  credential?: VideoCredential;
  agent: string;
  runId: string;
  chatId?: number | string;
  overrideAccess: boolean;
  target: SaveTarget;
  model: string;
  call: GenerateVideoInput;
};

/** The sign-in details an auth strategy adds to `req.user`, which the user's row doesn't hold. */
export type VideoCredential = {
  _strategy?: string;
  apiKeyId?: number | string;
  apiKey?: Record<string, unknown>;
};

const CREDENTIAL_FIELDS = ['_strategy', 'apiKeyId', 'apiKey'] as const;

/** Reads the {@link VideoCredential} on `user`, if it has one. */
export function videoCredential(user: unknown): VideoCredential | undefined {
  if (!user || typeof user !== 'object') return undefined;

  const entries = CREDENTIAL_FIELDS.flatMap((field) => {
    const value = (user as Record<string, unknown>)[field];

    return value === undefined || value === null ? [] : [[field, value]];
  });

  return entries.length ? (Object.fromEntries(entries) as VideoCredential) : undefined;
}

type StartOutput = { operation: GetVideoStatusOpts['operation']; warnings?: unknown[] };

type PollOutput = { done: true } | { error: string };

type SaveOutput = { file: MediaFile };

type Kept = Partial<Pick<VideoJob, 'status' | 'file' | 'error'>> & {
  owner: VideoJobInput['user'] | null;
  row: number | string;
  createdAt: string;
};

const keptKey = (key: string) => `ai-media:video:${key}`;

type JobLogEntry = { taskID?: string; state?: string; output?: unknown };

type JobDoc = {
  id: number | string;
  createdAt: string;
  workflowSlug?: string | null;
  input?: unknown;
  log?: JobLogEntry[] | null;
  hasError?: boolean | null;
  error?: unknown;
};

async function runRequest(req: FrogBotRequest, input: VideoJobInput): Promise<FrogBotRequest> {
  if (!input.user) return req;

  const user = await req.frogbot.findByID({
    collection: input.user.collection,
    id: input.user.id,
    depth: 0,
    overrideAccess: true,
    req,
  });

  return req.frogbot.createRequest({
    user: { ...user, collection: input.user.collection, ...input.credential },
  });
}

async function findJob(req: FrogBotRequest, id: number | string): Promise<JobDoc | undefined> {
  const found = await req.frogbot.find({
    collection: JOBS,
    where: { id: { equals: id } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
    req,
  });

  return found.docs[0] as JobDoc | undefined;
}

function isCancelled(job: JobDoc | undefined): boolean {
  return Boolean((job?.error as { cancelled?: unknown } | null | undefined)?.cancelled);
}

async function stopIfCancelled(req: FrogBotRequest, id: number | string): Promise<void> {
  const job = await findJob(req, id);

  if (!job || isCancelled(job)) throw new JobCancelledError(`Job ${id} was cancelled`);
}

async function wait(req: FrogBotRequest, id: number | string, ms: number): Promise<void> {
  for (let waited = 0; waited < ms; waited += CHECK_MS) {
    await new Promise((resolve) => setTimeout(resolve, Math.min(CHECK_MS, ms - waited)));
    await stopIfCancelled(req, id);
  }
}

/**
 * The video job: `start` pays for the generation and keeps the provider's reference, `poll` waits
 * for the video, and `save` saves it. Payload keeps each step's output on the job row and a retry
 * skips the steps that finished, so a retry or a restart never starts a second generation.
 */
export function videoWorkflow(): WorkflowConfig<VideoJobInput> {
  return {
    slug: VIDEO_WORKFLOW,
    label: 'Generate video',
    queue: VIDEO_QUEUE,
    retries: 3,
    handler: async ({ job, req, inlineTask }) => {
      const { input } = job;
      const { call, model, overrideAccess } = input;
      const asUser = await runRequest(req, input);
      const ctx: ToolCtx = {
        req: asUser,
        agent: {
          slug: input.agent,
          runId: input.runId,
          ...(input.chatId === undefined ? {} : { chatId: input.chatId }),
        },
        overrideAccess,
      };

      const status = (operation: GetVideoStatusOpts['operation']) =>
        asUser.frogbot.getVideoStatus({
          model: model as ModelId,
          operation,
          req: asUser,
          overrideAccess,
        });

      const started = await inlineTask<object, StartOutput>('start', {
        retries: 0,
        task: async () => {
          const references = await readReferences(ctx, call.references ?? [], 'media');
          const result = await asUser.frogbot.startVideo({
            model: model as ModelId,
            prompt: call.prompt,
            ...(call.aspectRatio ? { aspectRatio: call.aspectRatio } : {}),
            ...(call.resolution ? { resolution: call.resolution } : {}),
            ...(call.duration === undefined ? {} : { duration: call.duration }),
            ...(call.fps === undefined ? {} : { fps: call.fps }),
            ...(call.seed === undefined ? {} : { seed: call.seed }),
            ...(call.generateAudio === undefined ? {} : { generateAudio: call.generateAudio }),
            ...(references.length
              ? {
                  inputReferences: references.map((file) => ({
                    data: file.data,
                    mediaType: file.mimeType,
                  })),
                }
              : {}),
            req: asUser,
            overrideAccess,
          });

          return {
            output: {
              operation: result.operation,
              ...(result.warnings.length ? { warnings: result.warnings } : {}),
            },
          };
        },
      });

      const keep = (outcome: Pick<VideoJob, 'status' | 'file' | 'error'>) =>
        req.frogbot.kv.set(keptKey(input.key), {
          ...outcome,
          owner: input.user ?? null,
          row: job.id,
          createdAt: job.createdAt,
        } satisfies Kept);

      let made: Awaited<ReturnType<typeof status>> | undefined;

      const polled = await inlineTask<object, PollOutput>('poll', {
        retries: 3,
        task: async () => {
          const deadline = Date.parse(job.createdAt) + TIMEOUT_MS;

          for (let next = FIRST_WAIT_MS; ; next = Math.min(next * 2, MAX_WAIT_MS)) {
            await stopIfCancelled(req, job.id);
            const result = await status(started.operation);

            if (result.status === 'completed') {
              made = result;

              return { output: { done: true } };
            }

            if (result.status === 'error') return { output: { error: result.error } };
            if (Date.now() > deadline) return { output: { error: 'Video generation timed out.' } };

            await wait(req, job.id, next);
          }
        },
      });

      if ('error' in polled) {
        await keep({ status: 'failed', error: polled.error });

        return;
      }

      await inlineTask<object, SaveOutput>('save', {
        retries: 3,
        task: async () => {
          const marked = (await req.frogbot.kv.get(keptKey(input.key))) as Kept | null;

          if (marked?.status !== 'saving') {
            await stopIfCancelled(req, job.id);
            await keep({ status: 'saving' });
          }

          try {
            const result = made ?? (await status(started.operation));
            const video = result.status === 'completed' ? result.videos[0] : undefined;

            if (!video) throw new Error('The video model returned no video.');

            const file = await saveFile(ctx, input.target, {
              data: video.uint8Array,
              mimeType: video.mediaType,
              filename: mediaFilename(call.alt, video.mediaType, 0, 1),
              alt: call.alt,
            });

            try {
              await keep({ status: 'done', file });
            } catch (error) {
              await req.frogbot
                .delete({ collection: file.collection, id: file.id, overrideAccess: true, req })
                .catch(() => undefined);

              throw error;
            }

            return { output: { file } };
          } catch (error) {
            if (isCancelled(await findJob(req, job.id).catch(() => undefined))) {
              await keep({
                status: 'failed',
                error: `The video was made but couldn't be saved: ${error instanceof Error ? error.message : String(error)}`,
              }).catch(() => undefined);
            }

            throw error;
          }
        },
      });
    },
  };
}

function stepOutput<T>(job: JobDoc, step: string): T | undefined {
  const entry = job.log?.find((item) => item.taskID === step && item.state === 'succeeded');

  return entry?.output as T | undefined;
}

function errorMessage(job: JobDoc): string {
  const error = job.error as { message?: unknown } | null | undefined;

  return typeof error?.message === 'string' && error.message
    ? error.message
    : 'The video job failed.';
}

function toVideoJob(job: JobDoc): VideoJob {
  const base = { jobId: String(job.id), createdAt: job.createdAt };
  const started = stepOutput<StartOutput>(job, 'start');
  const polled = stepOutput<PollOutput>(job, 'poll');
  const saved = stepOutput<SaveOutput>(job, 'save');
  const warnings = started?.warnings?.length ? { warnings: started.warnings } : {};

  if (isCancelled(job)) return { ...base, status: 'cancelled' };
  if (saved) return { ...base, status: 'done', file: saved.file, ...warnings };
  if (polled && 'error' in polled) return { ...base, status: 'failed', error: polled.error };
  if (job.hasError) return { ...base, status: 'failed', error: errorMessage(job) };
  if (polled) return { ...base, status: 'saving', ...warnings };
  if (started) return { ...base, status: 'running', ...warnings };

  return { ...base, status: 'queued' };
}

function sameID(a: unknown, b: unknown): boolean {
  return a !== undefined && a !== null && String(a) === String(b);
}

async function findKept(
  req: FrogBotRequest,
  jobId: string,
  overrideAccess: boolean,
): Promise<Kept> {
  const kept = (await req.frogbot.kv.get(keptKey(jobId))) as Kept | null;
  const user = req.user as { id?: unknown; collection?: unknown } | null | undefined;
  const owner = kept?.owner;

  if (
    !kept ||
    !(
      overrideAccess ||
      (owner && sameID(user?.id, owner.id) && user?.collection === owner.collection)
    )
  ) {
    throw frogbotError('doc.not-found', `No video job "${jobId}" that you can read.`);
  }

  return kept;
}

/**
 * Reads a video job as `req`'s user: one started by someone else fails the same way as one that
 * doesn't exist. `overrideAccess` reads any video job.
 */
export async function readVideoJob(
  req: FrogBotRequest,
  jobId: string,
  overrideAccess: boolean,
): Promise<VideoJob> {
  const kept = await findKept(req, jobId, overrideAccess);
  const base = { jobId, createdAt: kept.createdAt };

  const job = await findJob(req, kept.row);
  const input = job?.input as Partial<VideoJobInput> | undefined;

  const outcome = kept.status !== undefined && kept.status !== 'cancelled';

  if (job && job.workflowSlug === VIDEO_WORKFLOW && input?.key === jobId) {
    const read = toVideoJob(job);

    if (!(outcome && read.status === 'cancelled')) return { ...read, jobId };
  }

  if (!kept.status) return { ...base, status: 'failed', error: 'The video job is gone.' };

  return {
    ...base,
    status: kept.status,
    ...(kept.file ? { file: kept.file } : {}),
    ...(kept.error ? { error: kept.error } : {}),
  };
}

/**
 * Cancels a video job that is queued or still being made; a cancelled job saves nothing. Once the
 * save has started, the video is already paid for, so the job is left to finish and the answer is
 * `saving`, then `done`, even when the cancel lands as the save starts.
 */
export async function cancelVideoJob(
  req: FrogBotRequest,
  jobId: string,
  overrideAccess: boolean,
): Promise<VideoJob> {
  const current = await readVideoJob(req, jobId, overrideAccess);

  if (current.status !== 'queued' && current.status !== 'running') return current;

  const { row } = await findKept(req, jobId, overrideAccess);
  await req.frogbot.jobs.cancelByID({ id: row, overrideAccess: true, req });

  return readVideoJob(req, jobId, overrideAccess);
}

/** Queues a video job, starts it in this process at once, and returns its public ID. */
export async function startVideoJob(
  req: FrogBotRequest,
  input: Omit<VideoJobInput, 'key'>,
): Promise<string> {
  const key = randomUUID();
  const job = (await req.frogbot.jobs.queue({
    workflow: VIDEO_WORKFLOW,
    input: { ...input, key },
    overrideAccess: true,
    req,
  })) as { id: number | string; createdAt: string };

  await req.frogbot.kv.set(keptKey(key), {
    owner: input.user ?? null,
    row: job.id,
    createdAt: job.createdAt,
  } satisfies Kept);

  void req.frogbot.jobs.runByID({ id: job.id, overrideAccess: true }).catch((error: unknown) => {
    req.frogbot.logger.error(
      { err: error, job: job.id },
      '[plugin-ai-media] The video job failed.',
    );
  });

  return key;
}

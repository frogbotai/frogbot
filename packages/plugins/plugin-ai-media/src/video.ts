import type { Tool, ToolCtx, ToolSource } from 'frogbot';
import { z } from 'zod';

import { checkReferences, saveTarget } from './files.js';
import { referenceSchema } from './image.js';
import { cancelVideoJob, readVideoJob, startVideoJob, videoCredential } from './job.js';
import { remember } from './registry.js';
import type {
  GenerateVideoInput,
  GenerateVideoResult,
  VideoJob,
  VideoToolsOptions,
} from './types.js';

/** The chat card that shows a video job and, once it's done, the video. */
export const VIDEO_CARD = '@frogbotai/plugin-ai-media/client#VideoCard';

const MAX_REFERENCES = 4;

function videoInput(models: readonly string[]) {
  return z.object({
    prompt: z.string().min(1).describe('What happens in the clip, with every detail asked for.'),
    alt: z
      .string()
      .min(1)
      .max(300)
      .describe('A short description of the clip for people who can’t see it.'),
    model: z
      .enum(models as [string, ...string[]])
      .optional()
      .describe(`The model to use. Defaults to ${models[0]}.`),
    aspectRatio: z
      .string()
      .regex(/^\d+:\d+$/)
      .optional()
      .describe('Width to height, such as 16:9 for a wide clip.'),
    resolution: z
      .string()
      .regex(/^\d+x\d+$/)
      .optional()
      .describe('Width x height in pixels, such as 1280x720, when the person gave one.'),
    duration: z.number().positive().optional().describe('Length in seconds.'),
    fps: z.number().int().positive().optional().describe('Frames per second.'),
    seed: z.number().int().optional(),
    generateAudio: z.boolean().optional().describe('Whether the clip has sound.'),
    references: z
      .array(referenceSchema)
      .max(MAX_REFERENCES)
      .optional()
      .describe(
        'Images or clips to start from or follow, as returned by a media tool or named by the person.',
      ),
  });
}

const jobInput = z.object({
  jobId: z.string().min(1).describe('The `jobId` that generate_video returned.'),
});

/** The `generate_video` tool. */
export type GenerateVideoTool = Tool<ReturnType<typeof videoInput>, GenerateVideoResult>;

/** The `video_status` and `cancel_video` tools. */
export type VideoJobTool = Tool<typeof jobInput, VideoJob>;

function checkOptions(options: VideoToolsOptions, kit: string): void {
  if (!Array.isArray(options.models) || options.models.length === 0) {
    throw new Error(`[plugin-ai-media] ${kit} needs at least one model in \`models\`.`);
  }
}

async function checkModelAccess(ctx: ToolCtx, model: string): Promise<void> {
  const allow = ctx.req.frogbot.config.ai?.access.generate;

  if (ctx.overrideAccess || !allow) return;

  if (!(await allow({ req: ctx.req, model }))) {
    throw new Error(`You can't use the video model "${model}".`);
  }
}

function shared({ access, approval }: VideoToolsOptions) {
  return { ...(access ? { access } : {}), ...(approval === undefined ? {} : { approval }) };
}

/**
 * `generate_video`: queues a job that makes a clip with one of `models` and saves it, and returns
 * the job's ID at once. The person sees the job on the call's card.
 */
export function generateVideoTool(options: VideoToolsOptions): GenerateVideoTool {
  checkOptions(options, 'generateVideoTool');
  const { destination, models } = options;

  const tool: GenerateVideoTool = {
    slug: 'generate_video',
    label: 'Generate video',
    summary: ({ calls }) =>
      calls.length === 1 ? 'started a video' : `started ${calls.length} videos`,
    component: VIDEO_CARD,
    description:
      'Make a short video clip with a video model, in the background, and save it. It returns a `jobId` at once and takes a few minutes. The person sees progress, and then the clip, on this call’s card, so don’t describe or link it; tell them it’s on its way. Use video_status to get the saved file once it’s done, for example to pass it on as a reference. Each call is a new paid generation, so don’t call it again for a clip that is still being made.',
    inputSchema: videoInput(models),
    ...shared(options),
    execute: async (input, ctx) => {
      const model = input.model ?? models[0];

      if (!models.includes(model as (typeof models)[number])) {
        throw new Error(
          `Model "${model}" isn't one this tool may use. Use one of: ${models.join(', ')}.`,
        );
      }

      await checkModelAccess(ctx, model);

      const call = input as GenerateVideoInput;
      const target = await saveTarget(ctx, destination, call, 'video');
      await checkReferences(ctx, call.references ?? [], 'media');

      const user = ctx.req.user as { id?: number | string; collection?: string } | null;
      const credential = videoCredential(user);
      const jobId = await startVideoJob(ctx.req, {
        ...(user?.id !== undefined && user.collection
          ? { user: { collection: user.collection, id: user.id } }
          : {}),
        ...(credential ? { credential } : {}),
        agent: ctx.agent.slug,
        runId: ctx.agent.runId,
        ...(ctx.agent.chatId === undefined ? {} : { chatId: ctx.agent.chatId }),
        overrideAccess: ctx.overrideAccess,
        target,
        model,
        call,
      });

      return { jobId, status: 'queued' };
    },
  };

  remember(tool, destination);

  return tool;
}

/** `video_status`: a video job's status and, once it's done, the saved file. */
export function videoStatusTool(options: VideoToolsOptions): VideoJobTool {
  checkOptions(options, 'videoStatusTool');

  return {
    slug: 'video_status',
    label: 'Video status',
    description:
      'Check a video job that generate_video started, by its `jobId`. Once `status` is `done`, `file` is the saved clip, with the `collection` and `id` to pass as a reference.',
    inputSchema: jobInput,
    ...shared(options),
    execute: ({ jobId }, ctx) => readVideoJob(ctx.req, jobId, ctx.overrideAccess),
    sources: (result) =>
      result.file && !result.file.pointer?.startsWith('asset:')
        ? [{ collection: result.file.collection, id: result.file.id, title: result.file.alt }]
        : ([] as ToolSource[]),
  };
}

/** `cancel_video`: stops a video job that hasn't finished. A cancelled job saves nothing. */
export function cancelVideoTool(options: VideoToolsOptions): VideoJobTool {
  checkOptions(options, 'cancelVideoTool');

  return {
    slug: 'cancel_video',
    label: 'Cancel video',
    description:
      'Stop a video job that generate_video started, by its `jobId`, when the person no longer wants it. A job that has already finished is left as it is.',
    inputSchema: jobInput,
    ...shared(options),
    execute: ({ jobId }, ctx) => cancelVideoJob(ctx.req, jobId, ctx.overrideAccess),
  };
}

/**
 * The video tool kit: `generate_video`, `video_status` and `cancel_video`. Each is also exported
 * on its own, with the same options.
 */
export function videoTools(
  options: VideoToolsOptions,
): [GenerateVideoTool, VideoJobTool, VideoJobTool] {
  return [generateVideoTool(options), videoStatusTool(options), cancelVideoTool(options)];
}

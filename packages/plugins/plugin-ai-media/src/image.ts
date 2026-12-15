import type { Tool, ToolSource } from 'frogbot';
import { z } from 'zod';

import { mediaFilename, readReferences, saveFile, saveTarget } from './files.js';
import { remember } from './registry.js';
import type {
  GenerateImageInput,
  GenerateImageResult,
  ImageToolsOptions,
  MediaFile,
} from './types.js';

/** The chat card that shows a call's images. */
export const MEDIA_CARD = '@frogbotai/plugin-ai-media/client#MediaCard';

const MAX_IMAGES = 4;
const MAX_REFERENCES = 4;

export const referenceSchema = z.object({
  collection: z.string().min(1).describe('The `collection` of a file a media tool returned.'),
  id: z.union([z.string().min(1), z.number()]).describe('That file’s `id`.'),
});

function imageInput(models: readonly string[]) {
  return z.object({
    prompt: z.string().min(1).describe('What to draw, with every detail the person asked for.'),
    alt: z
      .string()
      .min(1)
      .max(300)
      .describe('A short description of the image for people who can’t see it.'),
    model: z
      .enum(models as [string, ...string[]])
      .optional()
      .describe(`The model to use. Defaults to ${models[0]}.`),
    n: z
      .number()
      .int()
      .min(1)
      .max(MAX_IMAGES)
      .optional()
      .describe('How many images to make, to offer alternatives. Defaults to 1.'),
    size: z
      .string()
      .regex(/^\d+x\d+$/)
      .optional()
      .describe('Width x height in pixels, such as 1536x1024, when the person gave one.'),
    aspectRatio: z
      .string()
      .regex(/^\d+:\d+$/)
      .optional()
      .describe('Width to height, such as 16:9 for a wide image.'),
    seed: z.number().int().optional(),
    references: z
      .array(referenceSchema)
      .max(MAX_REFERENCES)
      .optional()
      .describe('Images to edit or follow, as returned by a media tool or named by the person.'),
  });
}

/** The `generate_image` tool. */
export type GenerateImageTool = Tool<ReturnType<typeof imageInput>, GenerateImageResult>;

function checkModel(models: readonly string[], model: string): void {
  if (!models.includes(model)) {
    throw new Error(
      `Model "${model}" isn't one this tool may use. Use one of: ${models.join(', ')}.`,
    );
  }
}

/**
 * The image tool kit: `generate_image`, which makes images with one of `models` and saves each
 * one, as a private file of the chat or in `destination`.
 */
export function imageTools(options: ImageToolsOptions): [GenerateImageTool] {
  const { access, approval, destination, models } = options;

  if (!Array.isArray(models) || models.length === 0) {
    throw new Error('[plugin-ai-media] imageTools needs at least one model in `models`.');
  }

  const tool: GenerateImageTool = {
    slug: 'generate_image',
    label: 'Generate image',
    summary: ({ calls }) => {
      const count = calls.reduce((sum, call) => sum + (call.output?.files.length ?? 0), 0);

      return `generated ${count} image${count === 1 ? '' : 's'}`;
    },
    component: MEDIA_CARD,
    description:
      'Make images with an image model and save them. The person sees them on this call’s card at once, so don’t describe or link them. To offer alternatives, set `n`. Each saved file comes back with its `collection` and `id`: pass those as `references` to edit or vary it, or to another media tool. Each call is a new paid generation, so don’t call it again for an image you already have.',
    inputSchema: imageInput(models),
    ...(access ? { access } : {}),
    ...(approval === undefined ? {} : { approval }),
    execute: async (input, ctx) => {
      const model = input.model ?? models[0];
      checkModel(models, model);

      const call = input as GenerateImageInput;
      const target = await saveTarget(ctx, destination, call);
      const images = await readReferences(ctx, input.references ?? [], 'image');

      const result = await ctx.req.frogbot.generateImage({
        model: model as (typeof models)[number],
        prompt: images.length
          ? { text: input.prompt, images: images.map((image) => image.data) }
          : input.prompt,
        ...(input.n === undefined ? {} : { n: input.n }),
        ...(input.size === undefined ? {} : { size: input.size }),
        ...(input.aspectRatio === undefined
          ? {}
          : { aspectRatio: input.aspectRatio as `${number}:${number}` }),
        ...(input.seed === undefined ? {} : { seed: input.seed }),
        ...(ctx.abortSignal ? { abortSignal: ctx.abortSignal } : {}),
        req: ctx.req,
        overrideAccess: ctx.overrideAccess,
      });

      const files: MediaFile[] = [];

      for (const [index, image] of result.images.entries()) {
        files.push(
          await saveFile(ctx, target, {
            data: image.uint8Array,
            mimeType: image.mediaType,
            filename: mediaFilename(input.alt, image.mediaType, index, result.images.length),
            alt: input.alt,
          }),
        );
      }

      return { files, ...(result.warnings.length ? { warnings: result.warnings } : {}) };
    },
    sources: (result) =>
      destination
        ? result.files.map((file): ToolSource => ({
            collection: file.collection,
            id: file.id,
            title: file.alt,
          }))
        : [],
  };

  remember(tool, destination);

  return [tool];
}

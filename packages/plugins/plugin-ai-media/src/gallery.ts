import type { ArtifactKind, ClientTool } from 'frogbot';
import { z } from 'zod';

/** The most candidates one gallery or one choice holds. */
export const MAX_CHOICES = 8;

const MediaItem = z.object({
  collection: z
    .string()
    .trim()
    .min(1)
    .describe('The file’s collection, as a media tool returned it.'),
  id: z
    .union([z.string().min(1), z.number()])
    .describe('The file’s ID, as a media tool returned it.'),
  alt: z.string().max(300).describe('What the file shows, for people who can’t see it.'),
  pointer: z
    .string()
    .regex(/^asset:[^\s]+$/)
    .optional()
    .describe('The file’s `asset:<id>` pointer, when the media tool returned one.'),
});

const GalleryContent = z.object({
  items: z.array(MediaItem).min(1).max(MAX_CHOICES).describe('The files to show, in order.'),
});

const ChooseMediaInput = z.object({
  question: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .optional()
    .describe('What the person is choosing for, such as "Which photo goes on the launch post?"'),
  items: z.array(MediaItem).min(2).max(MAX_CHOICES).describe('The candidates, as in the gallery.'),
});

const ChooseMediaOutput = z.object({
  collection: z.string(),
  id: z.union([z.string(), z.number()]),
});

/** A file shown in a gallery or offered by `choose_media`: a saved file's collection, ID and alt text. */
export type MediaItem = z.output<typeof MediaItem>;

/** What `choose_media` takes: the candidates, and what the choice is for. */
export type ChooseMediaInput = z.output<typeof ChooseMediaInput>;

/** What `choose_media` returns: the file the person pressed **Use this** on. */
export type ChooseMediaOutput = z.output<typeof ChooseMediaOutput>;

const same = (item: MediaItem, chosen: ChooseMediaOutput) =>
  item.collection === chosen.collection && String(item.id) === String(chosen.id);

/**
 * Asks the person to pick one of several files and waits, as `question` does. **Use this**, on
 * its card or in a media gallery, answers it with the file's `{ collection, id }`. It comes with
 * `mediaGallery`; the agent decides what to do with the choice.
 */
export const chooseMedia: ClientTool<typeof ChooseMediaInput, typeof ChooseMediaOutput> = {
  component: '@frogbotai/plugin-ai-media/client#ChooseMediaCard',
  slug: 'choose_media',
  label: { en: 'Choose media' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'asked for a pick' : `asked for ${calls.length} picks`,
  description: [
    'Ask the person to pick one of several generated files and wait for the pick.',
    'Pass the candidates as the media tools returned them. The answer is the chosen file’s `{ collection, id }`:',
    'use it, for example as a reference for the next image or video. Do not call other tools in the same step.',
  ].join(' '),
  inputSchema: ChooseMediaInput,
  outputSchema: ChooseMediaOutput,
  client: {
    kind: 'choose_media',
    validate: ({ input, output }) =>
      (input as ChooseMediaInput).items.some((item) => same(item, output as ChooseMediaOutput))
        ? true
        : 'Choose one of the files offered.',
  },
};

const instructions = [
  'A gallery of generated images or videos the person can preview and compare beside the chat.',
  'After a media tool returns two or more files, create one with each file’s `collection`, `id`, `alt` and `pointer` (when it has one) exactly as the tool returned them, in order: the `pointer` keeps a chat file while the gallery names it.',
  'To let the person pick one, call `choose_media` with the same items: they press **Use this** in the gallery or on its card, and you get the chosen file.',
  'Never put file contents or URLs in the gallery.',
].join(' ');

/**
 * An artifact kind that shows saved images and videos side by side, with preview, compare and
 * **Use this**. List it in an agent's `artifacts`; it brings `choose_media`.
 */
export const mediaGallery: ArtifactKind<typeof GalleryContent> = {
  slug: 'media-gallery',
  label: 'Gallery',
  icon: 'image',
  component: '@frogbotai/plugin-ai-media/client#MediaGallery',
  content: GalleryContent,
  instructions,
  tools: [chooseMedia],
};

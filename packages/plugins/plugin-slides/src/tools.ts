import {
  type AnyArtifactKind,
  ARTIFACT_TOOL_CARD,
  type ArtifactKind,
  type ToolCtx,
  updateChatArtifact,
} from 'frogbot';
import { z } from 'zod';

import { SLIDE_LIMITS } from './limits.js';
import { sanitizeSlideHtml } from './sanitizer.js';
import {
  duplicateSlide,
  extractSpeakerNotes,
  normalizeDeck,
  readAside,
  slideFaceSchema,
  type SlideRecord,
  type slidesContentSchema,
  type SlidesDeck,
  slideSectionSchema,
  slideSizeSchema,
  slideTransitionSchema,
  uniqueSlideId,
  unskipSlide,
  withSpeakerNotes,
} from './schema.js';

type SlideTool = NonNullable<AnyArtifactKind['tools']>[number];

const idInput = z
  .union([z.string(), z.number()])
  .describe('The slides artifact, as `artifact:<id>` or its bare id');

const baseRevisionInput = z
  .number()
  .int()
  .describe(
    'The revision you last read or wrote. A stale one returns `version_conflict` with the latest deck.',
  );

const upsertSlideInputSchema = z.object({
  id: z.string().optional().describe('Slide id (updates in place if it exists; otherwise inserts)'),
  html: z.string().max(SLIDE_LIMITS.maxSlideHtmlLength).optional(),
  notes: z.string().max(SLIDE_LIMITS.maxNotesLength).optional(),
  transition: slideTransitionSchema.optional(),
  skipped: z.boolean().optional(),
  section: z.string().max(300).optional(),
  insertAfter: z
    .string()
    .optional()
    .describe('When adding a new slide, insert immediately after this slide id'),
  insertAt: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe('When adding a new slide, insert at this 0-based index'),
});

type IncomingSlide = z.infer<typeof upsertSlideInputSchema>;

const upsertInput = z.object({
  id: idInput,
  baseRevision: baseRevisionInput,
  title: z.string().min(1).max(200).optional().describe('Updated deck title, if changed'),
  size: slideSizeSchema.optional().describe('Canvas aspect ratio: "16:9" or "4:3"'),
  css: z.string().optional().describe('Full updated shared deck.css stylesheet'),
  faces: z
    .record(z.string(), slideFaceSchema)
    .optional()
    .describe('Additional or updated Google Font faces merged into deck.faces'),
  sections: z
    .record(z.string().max(64), slideSectionSchema)
    .optional()
    .describe('Updated deck outline sections'),
  cover: z.string().optional().describe('Slide id to use as cover thumbnail'),
  slides: z
    .array(upsertSlideInputSchema)
    .max(SLIDE_LIMITS.maxSlides)
    .optional()
    .describe('Slides to insert or update in place (matched by `id`)'),
});

const editInput = z.object({
  id: idInput,
  baseRevision: baseRevisionInput,
  target: z
    .enum(['slide', 'css'])
    .default('slide')
    .describe('Edit a slide HTML or shared deck.css'),
  slideId: z
    .string()
    .optional()
    .describe('Required when `target` is "slide": the slide id to edit'),
  find: z.string().min(1).describe('Exact substring to find'),
  replace: z.string().describe('Replacement text'),
  all: z
    .boolean()
    .optional()
    .describe('Replace every occurrence instead of requiring a unique match'),
});

const reorderInput = z.object({
  id: idInput,
  baseRevision: baseRevisionInput,
  order: z
    .array(z.string())
    .optional()
    .describe(
      'New order of slide ids. Any existing ids omitted stay appended in their previous order.',
    ),
  deleteIds: z.array(z.string()).optional().describe('Slide ids to remove from the deck'),
  duplicateId: z.string().optional().describe('Slide id to duplicate right after itself'),
  skipIds: z.array(z.string()).optional().describe('Slide ids to mark as skipped in Present mode'),
  unskipIds: z.array(z.string()).optional().describe('Slide ids to unskip'),
  transitions: z
    .record(z.string(), slideTransitionSchema)
    .optional()
    .describe('Map of slideId -> transition ("none" | "fade" | "push" | "magic")'),
});

function cleanSlideHtml(html: string, slideId: string): string {
  const slide = sanitizeSlideHtml(html, slideId);

  if (slide.held) throw new Error(slide.holdReason);

  return slide.html;
}

function insertSlide(
  slides: SlideRecord[],
  slide: SlideRecord,
  { insertAfter, insertAt }: IncomingSlide,
): SlideRecord[] {
  const after = slides.findIndex(({ id }) => id === insertAfter);
  const at = insertAfter ? (after === -1 ? slides.length : after + 1) : (insertAt ?? slides.length);

  return [...slides.slice(0, at), slide, ...slides.slice(at)];
}

function upsertSlide(slides: SlideRecord[], incoming: IncomingSlide): SlideRecord[] {
  const existing = slides.find((slide) => slide.id === incoming.id);
  const id =
    existing?.id ??
    uniqueSlideId(
      slides.map((slide) => slide.id),
      incoming.id,
    );

  const slide: SlideRecord = {
    id,
    html:
      existing && incoming.html === undefined
        ? existing.html
        : cleanSlideHtml(incoming.html ?? '', id),
    transition: incoming.transition ?? existing?.transition,
    skipped: incoming.skipped ?? existing?.skipped,
    section: incoming.section ?? existing?.section,
  };

  const notes =
    incoming.notes ??
    (readAside(incoming.html ?? '') || (existing ? extractSpeakerNotes(existing) : ''));

  const next = withSpeakerNotes(incoming.skipped === false ? unskipSlide(slide) : slide, notes);

  return existing
    ? slides.map((item) => (item === existing ? next : item))
    : insertSlide(slides, next, incoming);
}

function upsertSlides(deck: SlidesDeck, input: z.infer<typeof upsertInput>): SlidesDeck {
  return {
    ...deck,
    title: input.title ?? deck.title,
    size: input.size ?? deck.size,
    css: input.css ?? deck.css,
    faces: input.faces ? { ...deck.faces, ...input.faces } : deck.faces,
    sections: input.sections ?? deck.sections,
    cover: input.cover ?? deck.cover,
    slides: (input.slides ?? []).reduce(upsertSlide, deck.slides),
  };
}

function replaceText(
  source: string,
  label: string,
  { find, replace, all }: z.infer<typeof editInput>,
): string {
  const matches = source.split(find).length - 1;

  if (matches === 0) {
    throw new Error(
      `\`find\` matched nothing in ${label}. Read the artifact and copy the exact text.`,
    );
  }

  if (matches > 1 && !all) {
    throw new Error(
      `\`find\` matched ${matches} times in ${label}. Add surrounding text or set \`all: true\`.`,
    );
  }

  return source.replaceAll(find, () => replace);
}

function editSlides(deck: SlidesDeck, input: z.infer<typeof editInput>): SlidesDeck {
  if (input.target === 'css') {
    return { ...deck, css: replaceText(deck.css ?? '', 'deck.css', input) };
  }

  if (!input.slideId) throw new Error('`slideId` is required when `target` is "slide".');

  const slide = deck.slides.find(({ id }) => id === input.slideId);

  if (!slide) throw new Error(`Slide "${input.slideId}" was not found in this deck.`);

  const html = replaceText(slide.html, `slide "${slide.id}"`, input);
  const hadAside = readAside(slide.html) !== undefined;
  const notes = readAside(html) ?? (hadAside ? '' : (slide.notes ?? ''));
  const edited = withSpeakerNotes({ ...slide, html: cleanSlideHtml(html, slide.id) }, notes);

  return { ...deck, slides: deck.slides.map((item) => (item === slide ? edited : item)) };
}

function reorderSlides(deck: SlidesDeck, input: z.infer<typeof reorderInput>): SlidesDeck {
  const { order = [], deleteIds = [], duplicateId, skipIds = [], unskipIds = [] } = input;
  const transitions = new Map(Object.entries(input.transitions ?? {}));
  let slides = deck.slides.filter(({ id }) => !deleteIds.includes(id));
  const at = slides.findIndex(({ id }) => id === duplicateId);

  if (at !== -1) slides = duplicateSlide(slides, at);

  slides = [
    ...[...new Set(order)].flatMap((id) => slides.filter((slide) => slide.id === id)),
    ...slides.filter(({ id }) => !order.includes(id)),
  ];

  return {
    ...deck,
    slides: slides.map((slide) => {
      const next = {
        ...slide,
        skipped: skipIds.includes(slide.id) || slide.skipped,
        transition: transitions.get(slide.id) ?? slide.transition,
      };

      return unskipIds.includes(slide.id) ? unskipSlide(next) : next;
    }),
  };
}

/**
 * Builds the incremental slide-editing tools attached to `slidesArtifact.tools`:
 * - `slides_upsert`: add or update slides by id (plus shared `css`, `faces`, `sections`, `size`, `cover`)
 * - `slides_edit`: surgical find-and-replace inside one slide's HTML or shared `deck.css`
 * - `slides_reorder`: reorder, duplicate, delete, or skip/unskip slides without rewriting HTML
 */
export function createSlidesTools(
  getKind: () => ArtifactKind<typeof slidesContentSchema>,
): SlideTool[] {
  return [
    {
      slug: 'slides_upsert',
      label: 'Slides: Upsert',
      component: ARTIFACT_TOOL_CARD,
      ownRow: true,
      description:
        'Add new slides or update existing slides by `id` (recommended 2–4 slides per call). Can also update shared `css`, `faces`, `sections`, `size`, `cover`, or `title` without rewriting untouched slides.',
      inputSchema: upsertInput,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      execute: (input: z.infer<typeof upsertInput>, ctx: ToolCtx) =>
        updateChatArtifact(ctx, getKind(), {
          id: input.id,
          baseRevision: input.baseRevision,
          title: input.title,
          update: (deck) => upsertSlides(normalizeDeck(deck), input),
        }),
    },
    {
      slug: 'slides_edit',
      label: 'Slides: Edit',
      component: ARTIFACT_TOOL_CARD,
      ownRow: true,
      description:
        'Find and replace text inside a single slide HTML (by `slideId`) or inside shared `deck.css` (`target: "css"`). Preserves untouched slides and human edits.',
      inputSchema: editInput,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      execute: (input: z.infer<typeof editInput>, ctx: ToolCtx) =>
        updateChatArtifact(ctx, getKind(), {
          id: input.id,
          baseRevision: input.baseRevision,
          update: (deck) => editSlides(normalizeDeck(deck), input),
        }),
    },
    {
      slug: 'slides_reorder',
      label: 'Slides: Reorder',
      component: ARTIFACT_TOOL_CARD,
      ownRow: true,
      description:
        'Reorder slides by passing `order` (array of slide ids), or `deleteIds`, `duplicateId`, `skipIds`, `unskipIds`, or `transitions` without rewriting slide HTML.',
      inputSchema: reorderInput,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      execute: (input: z.infer<typeof reorderInput>, ctx: ToolCtx) =>
        updateChatArtifact(ctx, getKind(), {
          id: input.id,
          baseRevision: input.baseRevision,
          update: (deck) => reorderSlides(normalizeDeck(deck), input),
        }),
    },
  ];
}

import {
  type AnyArtifactKind,
  ARTIFACT_TOOL_CARD,
  readChatArtifact,
  type ToolCtx,
  updateChatArtifact,
} from 'frogbot';
import { z } from 'zod';

import { SLIDE_LIMITS } from './limits.js';
import { sanitizeSlideHtml } from './sanitizer.js';
import {
  extractSpeakerNotes,
  normalizeDeck,
  readAside,
  slideFaceSchema,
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
  title: z.string().max(200).optional(),
  body: z.string().max(4000).optional(),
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

function cleanSlideHtml(html: string, slideId: string): string {
  const slide = sanitizeSlideHtml(html, slideId);

  if (slide.held) throw new Error(slide.holdReason);

  return slide.html;
}

/**
 * Builds the incremental slide-editing tools attached to `slidesArtifact.tools`:
 * - `slides_upsert`: add or update slides by id (plus shared `css`, `faces`, `sections`, `size`, `cover`)
 * - `slides_edit`: surgical find-and-replace inside one slide's HTML or shared `deck.css`
 * - `slides_reorder`: reorder, duplicate, delete, or skip/unskip slides without rewriting HTML
 */
export function createSlidesTools(getKind: () => AnyArtifactKind): SlideTool[] {
  return [
    {
      slug: 'slides_upsert',
      label: 'Slides: Upsert',
      component: ARTIFACT_TOOL_CARD,
      ownRow: true,
      description:
        'Add new slides or update existing slides by `id` (recommended 2–4 slides per call). Can also update shared `css`, `faces`, `sections`, `size`, `cover`, or `title` without rewriting untouched slides.',
      inputSchema: z.object({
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
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      execute: async (
        input: {
          id: string | number;
          baseRevision: number;
          title?: string;
          size?: '16:9' | '4:3';
          css?: string;
          faces?: Record<string, { family: string; href?: string; src?: string }>;
          sections?: Record<string, { description: string; start: string }>;
          cover?: string;
          slides?: Array<z.infer<typeof upsertSlideInputSchema>>;
        },
        ctx: ToolCtx,
      ) => {
        const doc = await readChatArtifact(ctx, input.id);
        const kind = getKind();

        if (doc.revision !== input.baseRevision) {
          return {
            code: 'version_conflict' as const,
            currentRevision: doc.revision,
            updatedBy: doc.updatedBy,
            latestContent: kind.toModel ? kind.toModel(doc.content) : doc.content,
          };
        }

        const deck = normalizeDeck(doc.content);
        const slides = [...deck.slides];

        if (input.slides && input.slides.length > 0) {
          for (const incoming of input.slides) {
            const normalizedSingle = normalizeDeck({ slides: [incoming] }).slides[0];

            if (!normalizedSingle) continue;

            const existingIndex = incoming.id ? slides.findIndex((s) => s.id === incoming.id) : -1;

            if (existingIndex !== -1) {
              const existing = slides[existingIndex];
              const hasHtmlUpdate =
                incoming.html !== undefined ||
                incoming.title !== undefined ||
                incoming.body !== undefined;

              const baseRecord = {
                ...existing,
                html: hasHtmlUpdate
                  ? cleanSlideHtml(normalizedSingle.html, existing.id)
                  : existing.html,
                ...(incoming.transition !== undefined ? { transition: incoming.transition } : {}),
                ...(incoming.skipped !== undefined ? { skipped: incoming.skipped } : {}),
                ...(incoming.section !== undefined ? { section: incoming.section } : {}),
              };

              const nextNotes =
                incoming.notes ?? (readAside(incoming.html ?? '') || extractSpeakerNotes(existing));

              slides[existingIndex] = withSpeakerNotes(
                incoming.skipped === false ? unskipSlide(baseRecord) : baseRecord,
                nextNotes,
              );
            } else {
              const id = uniqueSlideId(
                slides.map((s) => s.id),
                incoming.id ?? 'slide',
              );

              const notes = incoming.notes ?? readAside(incoming.html ?? '') ?? '';
              const withNotes = withSpeakerNotes(
                {
                  id,
                  html: cleanSlideHtml(normalizedSingle.html, id),
                  ...(incoming.transition ? { transition: incoming.transition } : {}),
                  ...(incoming.skipped ? { skipped: true } : {}),
                  ...(incoming.section ? { section: incoming.section } : {}),
                },
                notes,
              );

              const record = incoming.skipped === false ? unskipSlide(withNotes) : withNotes;

              if (incoming.insertAfter) {
                const afterIdx = slides.findIndex((s) => s.id === incoming.insertAfter);

                if (afterIdx !== -1) slides.splice(afterIdx + 1, 0, record);
                else slides.push(record);
              } else if (incoming.insertAt !== undefined) {
                const at = Math.max(0, Math.min(slides.length, incoming.insertAt));

                slides.splice(at, 0, record);
              } else {
                slides.push(record);
              }
            }
          }
        }

        const nextDeck = {
          ...deck,
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.size !== undefined ? { size: input.size } : {}),
          ...(input.css !== undefined ? { css: input.css } : {}),
          ...(input.faces !== undefined
            ? { faces: { ...(deck.faces ?? {}), ...input.faces } }
            : {}),
          ...(input.sections !== undefined ? { sections: input.sections } : {}),
          ...(input.cover !== undefined ? { cover: input.cover } : {}),
          slides,
        };

        return updateChatArtifact(ctx, kind, {
          id: doc.id,
          baseRevision: input.baseRevision,
          content: nextDeck,
          title: input.title,
        });
      },
    },
    {
      slug: 'slides_edit',
      label: 'Slides: Edit',
      component: ARTIFACT_TOOL_CARD,
      ownRow: true,
      description:
        'Find and replace text inside a single slide HTML (by `slideId`) or inside shared `deck.css` (`target: "css"`). Preserves untouched slides and human edits.',
      inputSchema: z.object({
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
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      execute: async (
        input: {
          id: string | number;
          baseRevision: number;
          target: 'slide' | 'css';
          slideId?: string;
          find: string;
          replace: string;
          all?: boolean;
        },
        ctx: ToolCtx,
      ) => {
        const doc = await readChatArtifact(ctx, input.id);
        const kind = getKind();

        if (doc.revision !== input.baseRevision) {
          return {
            code: 'version_conflict' as const,
            currentRevision: doc.revision,
            updatedBy: doc.updatedBy,
            latestContent: kind.toModel ? kind.toModel(doc.content) : doc.content,
          };
        }

        const deck = normalizeDeck(doc.content);

        const applyReplace = (source: string, label: string): string => {
          const matches = source.split(input.find).length - 1;

          if (matches === 0) {
            throw new Error(
              `\`find\` matched nothing in ${label}. Read the artifact and copy the exact text.`,
            );
          }

          if (matches > 1 && !input.all) {
            throw new Error(
              `\`find\` matched ${matches} times in ${label}. Add surrounding text or set \`all: true\`.`,
            );
          }

          return input.all
            ? source.split(input.find).join(input.replace)
            : source.replace(input.find, () => input.replace);
        };

        let nextDeck = deck;

        if (input.target === 'css') {
          const updatedCss = applyReplace(deck.css ?? '', 'deck.css');

          nextDeck = { ...deck, css: updatedCss };
        } else {
          if (!input.slideId) {
            throw new Error('`slideId` is required when `target` is "slide".');
          }

          const idx = deck.slides.findIndex((s) => s.id === input.slideId);

          if (idx === -1) {
            throw new Error(`Slide "${input.slideId}" was not found in this deck.`);
          }

          const slide = deck.slides[idx];
          const replaced = applyReplace(slide.html, `slide "${slide.id}"`);
          const hadAside = readAside(slide.html) !== undefined;
          const nextNotes = readAside(replaced) ?? (hadAside ? '' : (slide.notes ?? ''));

          const updatedSlide = withSpeakerNotes(
            { ...slide, html: cleanSlideHtml(replaced, slide.id) },
            nextNotes,
          );

          const slides = deck.slides.map((item, at) => (at === idx ? updatedSlide : item));

          nextDeck = { ...deck, slides };
        }

        return updateChatArtifact(ctx, kind, {
          id: doc.id,
          baseRevision: input.baseRevision,
          content: nextDeck,
        });
      },
    },
    {
      slug: 'slides_reorder',
      label: 'Slides: Reorder',
      component: ARTIFACT_TOOL_CARD,
      ownRow: true,
      description:
        'Reorder slides by passing `order` (array of slide ids), or `deleteIds`, `duplicateId`, `skipIds`, `unskipIds`, or `transitions` without rewriting slide HTML.',
      inputSchema: z.object({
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
        skipIds: z
          .array(z.string())
          .optional()
          .describe('Slide ids to mark as skipped in Present mode'),
        unskipIds: z.array(z.string()).optional().describe('Slide ids to unskip'),
        transitions: z
          .record(z.string(), slideTransitionSchema)
          .optional()
          .describe('Map of slideId -> transition ("none" | "fade" | "push" | "magic")'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      execute: async (
        input: {
          id: string | number;
          baseRevision: number;
          order?: string[];
          deleteIds?: string[];
          duplicateId?: string;
          skipIds?: string[];
          unskipIds?: string[];
          transitions?: Record<string, 'none' | 'fade' | 'push' | 'magic'>;
        },
        ctx: ToolCtx,
      ) => {
        const doc = await readChatArtifact(ctx, input.id);
        const kind = getKind();

        if (doc.revision !== input.baseRevision) {
          return {
            code: 'version_conflict' as const,
            currentRevision: doc.revision,
            updatedBy: doc.updatedBy,
            latestContent: kind.toModel ? kind.toModel(doc.content) : doc.content,
          };
        }

        const deck = normalizeDeck(doc.content);
        let slides = [...deck.slides];

        if (input.deleteIds && input.deleteIds.length > 0) {
          const toDelete = new Set(input.deleteIds);

          slides = slides.filter((s) => !toDelete.has(s.id));
        }

        if (input.duplicateId) {
          const idx = slides.findIndex((s) => s.id === input.duplicateId);

          if (idx !== -1) {
            const source = slides[idx];
            const newId = uniqueSlideId(
              slides.map((s) => s.id),
              `${source.id}-copy`,
            );

            const html = source.html.replace(
              /(<section\b[^>]*\bid=)(["'])[^"']*\2/i,
              `$1"${newId}"`,
            );

            slides.splice(idx + 1, 0, { ...source, id: newId, html });
          }
        }

        if (input.order && input.order.length > 0) {
          const byId = new Map(slides.map((s) => [s.id, s]));
          const ordered: typeof slides = [];
          const seen = new Set<string>();

          for (const slideId of input.order) {
            const found = byId.get(slideId);

            if (found && !seen.has(slideId)) {
              ordered.push(found);
              seen.add(slideId);
            }
          }

          for (const slide of slides) {
            if (!seen.has(slide.id)) ordered.push(slide);
          }

          slides = ordered;
        }

        if (input.skipIds || input.unskipIds || input.transitions) {
          const skipSet = new Set(input.skipIds ?? []);
          const unskipSet = new Set(input.unskipIds ?? []);

          slides = slides.map((slide) => {
            const next = { ...slide };

            if (skipSet.has(slide.id)) next.skipped = true;

            if (input.transitions && slide.id in input.transitions) {
              next.transition = input.transitions[slide.id];
            }

            return unskipSet.has(slide.id) ? unskipSlide(next) : next;
          });
        }

        return updateChatArtifact(ctx, kind, {
          id: doc.id,
          baseRevision: input.baseRevision,
          content: { ...deck, slides },
        });
      },
    },
  ];
}

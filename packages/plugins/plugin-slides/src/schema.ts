import { z } from 'zod';

/** Slide canvas dimensions matching Claude Desktop 19.39161.1 Slides. */
export const SLIDE_DIMENSIONS = {
  '16:9': { width: 1920, height: 1080, margin: 128 },
  '4:3': { width: 1440, height: 1080, margin: 128 },
} as const;

export const SLIDE_LIMITS = {
  maxSlides: 500,
  maxFaces: 32,
  maxNotesLength: 4_000,
  maxSlideHtmlLength: 200_000,
  maxDeckCssLength: 100_000,
  maxElementsPerSlide: 200,
  maxDivNesting: 15,
  maxPinnedPerHost: 24,
  maxTableRows: 100,
  maxTableCols: 64,
  maxTableCells: 4_000,
  maxSvgBytes: 52_000,
  maxEmbedBytes: 16_000,
  maxEmbedsPerSlide: 8,
  maxTextChars: 20_000,
  maxDistinctColors: 512,
} as const;

export const SLIDE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export const FONT_FAMILY_PATTERN = /^[A-Za-z][A-Za-z0-9 _-]{0,39}$/;
export const GOOGLE_FONTS_PREFIX = 'https://fonts.googleapis.com/css2?';

export const slideSizeSchema = z.enum(['16:9', '4:3']);

export type SlideSize = z.infer<typeof slideSizeSchema>;

export const slideTransitionSchema = z.enum(['none', 'fade', 'push', 'magic']);

export type SlideTransition = z.infer<typeof slideTransitionSchema>;

export const slideFaceSchema = z.object({
  family: z
    .string()
    .regex(
      FONT_FAMILY_PATTERN,
      'Font family must start with a letter and be at most 40 characters',
    ),
  href: z
    .string()
    .url()
    .refine((value) => value.startsWith(GOOGLE_FONTS_PREFIX), {
      message: 'Font href must be a Google Fonts css2 URL',
    })
    .optional(),
  src: z.string().max(512).optional(),
});

export type SlideFace = z.infer<typeof slideFaceSchema>;

export const slideSectionSchema = z.object({
  description: z.string().max(300),
  start: z.string().regex(SLIDE_ID_PATTERN),
});

export type SlideSection = z.infer<typeof slideSectionSchema>;

export const slideRecordSchema = z.object({
  id: z.string().regex(SLIDE_ID_PATTERN, 'Slide id must match [A-Za-z0-9_-]{1,64}'),
  html: z
    .string()
    .max(SLIDE_LIMITS.maxSlideHtmlLength)
    .describe(
      'One <section id="...">...</section> on a 1920x1080 (or 1440x1080) canvas, with optional trailing <aside> speaker notes.',
    ),
  notes: z
    .string()
    .max(SLIDE_LIMITS.maxNotesLength)
    .optional()
    .describe('Speaker notes (plain text, up to 4,000 chars)'),
  transition: slideTransitionSchema
    .optional()
    .describe('Transition when leaving this slide: none, fade, push, or magic'),
  skipped: z.boolean().optional().describe('Whether this slide is skipped in Present and export'),
  section: z
    .string()
    .max(300)
    .optional()
    .describe('Optional section description starting at this slide'),
});

export type SlideRecord = z.infer<typeof slideRecordSchema>;

export const slidesContentSchema = z.object({
  v: z.literal(5).default(5),
  title: z.string().max(200).optional(),
  size: slideSizeSchema.optional().default('16:9'),
  css: z
    .string()
    .max(SLIDE_LIMITS.maxDeckCssLength)
    .optional()
    .describe(
      'Shared deck CSS (variables, layout classes, typography, @keyframes, .fragment rules). Plain CSS, no @import.',
    ),
  faces: z
    .record(z.string().max(64), slideFaceSchema)
    .optional()
    .refine((value) => !value || Object.keys(value).length <= SLIDE_LIMITS.maxFaces, {
      message: `At most ${SLIDE_LIMITS.maxFaces} font faces are allowed`,
    }),
  sections: z.record(z.string().max(64), slideSectionSchema).optional(),
  cover: z.string().regex(SLIDE_ID_PATTERN).optional(),
  slides: z.array(slideRecordSchema).max(SLIDE_LIMITS.maxSlides),
});

export type SlidesDeck = z.infer<typeof slidesContentSchema>;

export function slideDimensions(size: SlideSize | undefined = '16:9') {
  return SLIDE_DIMENSIONS[size === '4:3' ? '4:3' : '16:9'];
}

export function slugifySlideId(raw: string, fallback = 'slide'): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);

  return cleaned || fallback;
}

export function uniqueSlideId(existing: readonly string[], preferred = 'slide'): string {
  const taken = new Set(existing);
  const base = slugifySlideId(preferred);

  if (!taken.has(base)) return base;

  for (let index = 2; index < 10_000; index += 1) {
    const candidate = `${base}-${index}`;

    if (!taken.has(candidate)) return candidate;
  }

  return `${base}-${Date.now().toString(36)}`;
}

const ASIDE_REGEX = /<aside\b[^>]*>([\s\S]*?)<\/aside>\s*(?=<\/section>\s*$)/i;

function decodeBasicEntities(value: string): string {
  return value
    .replace(/&ldquo;/g, '“')
    .replace(/&rdquo;/g, '”')
    .replace(/&lsquo;/g, '‘')
    .replace(/&rsquo;/g, '’')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#160;|&nbsp;/g, ' ');
}

function escapeHtmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Extracts trailing `<aside>` speaker notes from slide HTML, falling back to `slide.notes`. */
export function extractSpeakerNotes(slide: Pick<SlideRecord, 'html' | 'notes'>): string {
  if (typeof slide.notes === 'string' && slide.notes.length > 0) return slide.notes;

  const match = ASIDE_REGEX.exec(slide.html);

  if (!match) return '';

  return decodeBasicEntities(match[1].replace(/<[^>]+>/g, '')).trim();
}

/** Updates speaker notes both on the record and synced with the trailing `<aside>` inside `<section>`. */
export function withSpeakerNotes(slide: SlideRecord, notes: string): SlideRecord {
  const trimmed = notes.slice(0, SLIDE_LIMITS.maxNotesLength);
  let html = slide.html;

  if (ASIDE_REGEX.test(html)) {
    html = trimmed
      ? html.replace(ASIDE_REGEX, `<aside>${escapeHtmlText(trimmed)}</aside>`)
      : html.replace(ASIDE_REGEX, '');
  } else if (trimmed && /<\/section>\s*$/i.test(html)) {
    html = html.replace(
      /<\/section>\s*$/i,
      `\n<aside>${escapeHtmlText(trimmed)}</aside>\n</section>`,
    );
  }

  return {
    ...slide,
    html,
    ...(trimmed ? { notes: trimmed } : { notes: undefined }),
  };
}

/** Reads `data-transition` or `slide.transition` consistently. */
export function resolveSlideTransition(
  slide: Pick<SlideRecord, 'html' | 'transition'>,
): SlideTransition {
  if (slide.transition) return slide.transition;

  const match = /<section\b[^>]*\bdata-transition=["'](fade|push|magic|none)["']/i.exec(slide.html);

  if (match) return match[1].toLowerCase() as SlideTransition;

  return 'none';
}

const HIDDEN_SECTION =
  /(<section\b(?:[^>"']|"[^"]*"|'[^']*')*?)\shidden(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?(?=[\s>])/i;

/** Both the record and imported HTML can mark a slide as skipped. */
export function isSlideSkipped(slide: Pick<SlideRecord, 'html' | 'skipped'>): boolean {
  return Boolean(slide.skipped) || HIDDEN_SECTION.test(slide.html);
}

/** An explicit request to show a slide clears both representations. */
export function unskipSlide(slide: SlideRecord): SlideRecord {
  const next = { ...slide, html: slide.html.replace(HIDDEN_SECTION, '$1') };
  delete next.skipped;

  return next;
}

/** Extracts a short readable title from a slide's HTML (first h1/h2/h3 or first paragraph). */
export function extractSlideTitle(slide: Pick<SlideRecord, 'id' | 'html'>, index?: number): string {
  const withoutAside = slide.html.replace(ASIDE_REGEX, '');
  const heading = /<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/i.exec(withoutAside);

  if (heading) {
    const text = decodeBasicEntities(heading[1].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();

    if (text) return text.slice(0, 80);
  }

  const para = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(withoutAside);

  if (para) {
    const text = decodeBasicEntities(para[1].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();

    if (text) return text.slice(0, 80);
  }

  return index !== undefined ? `Slide ${index + 1}` : slide.id;
}

type LegacySlide = {
  title?: unknown;
  body?: unknown;
  notes?: unknown;
};

function legacySlideToHtml(id: string, item: LegacySlide): string {
  const title = typeof item.title === 'string' ? item.title : '';
  const body = typeof item.body === 'string' ? item.body : '';
  const notes = typeof item.notes === 'string' ? item.notes : '';
  const lines = body
    .split('\n')
    .map((line) => line.replace(/^\s*[-*]\s*/, '').trim())
    .filter(Boolean);

  const items = lines.length
    ? `\n  <ul style="font-size:34px; line-height:1.5; color:#334155; display:flex; flex-direction:column; gap:18px; padding-left:40px; margin:0">\n${lines.map((line) => `    <li>${escapeHtmlText(line)}</li>`).join('\n')}\n  </ul>`
    : '';

  const aside = notes ? `\n  <aside>${escapeHtmlText(notes)}</aside>` : '';

  return `<section id="${escapeHtmlText(id)}" style="background:#f8fafc; color:#0f172a; padding:128px; display:flex; flex-direction:column; gap:40px">\n  <h2 style="font-size:64px; font-weight:600; line-height:1.1; margin:0">${escapeHtmlText(title || 'Untitled')}</h2>${items}${aside}\n</section>`;
}

/**
 * Defensively normalizes partial streaming content, full v5 decks, or legacy `{ title, body, notes }`
 * slide objects into a valid `SlidesDeck` without throwing.
 */
export function normalizeDeck(content: unknown): SlidesDeck {
  if (!content || typeof content !== 'object') {
    return { v: 5, size: '16:9', slides: [] };
  }

  const raw = content as Record<string, unknown>;
  const rawSlides = Array.isArray(raw.slides) ? raw.slides : [];
  const usedIds: string[] = [];
  const slides: SlideRecord[] = [];

  for (let index = 0; index < rawSlides.length; index += 1) {
    const entry = rawSlides[index];

    if (!entry || typeof entry !== 'object') continue;

    const item = entry as Record<string, unknown>;
    const rawId =
      typeof item.id === 'string' && SLIDE_ID_PATTERN.test(item.id) ? item.id : undefined;

    const id =
      rawId && !usedIds.includes(rawId)
        ? rawId
        : uniqueSlideId(usedIds, rawId ?? `slide-${index + 1}`);

    usedIds.push(id);

    let html = typeof item.html === 'string' ? item.html : '';

    if (!html && (typeof item.title === 'string' || typeof item.body === 'string')) {
      html = legacySlideToHtml(id, item);
    }

    const notes =
      typeof item.notes === 'string' ? item.notes.slice(0, SLIDE_LIMITS.maxNotesLength) : undefined;

    const transition =
      item.transition === 'fade' ||
      item.transition === 'push' ||
      item.transition === 'magic' ||
      item.transition === 'none'
        ? item.transition
        : undefined;

    const skipped = item.skipped === true ? true : undefined;
    const section = typeof item.section === 'string' ? item.section : undefined;

    slides.push({
      id,
      html,
      ...(notes ? { notes } : {}),
      ...(transition ? { transition } : {}),
      ...(skipped ? { skipped } : {}),
      ...(section ? { section } : {}),
    });
  }

  const faces: Record<string, SlideFace> = {};

  if (raw.faces && typeof raw.faces === 'object' && !Array.isArray(raw.faces)) {
    for (const [key, value] of Object.entries(raw.faces as Record<string, unknown>)) {
      const parsed = slideFaceSchema.safeParse(value);

      if (parsed.success && Object.keys(faces).length < SLIDE_LIMITS.maxFaces) {
        faces[key] = parsed.data;
      }
    }
  }

  const sections: Record<string, SlideSection> = {};

  if (raw.sections && typeof raw.sections === 'object' && !Array.isArray(raw.sections)) {
    for (const [key, value] of Object.entries(raw.sections as Record<string, unknown>)) {
      const parsed = slideSectionSchema.safeParse(value);

      if (parsed.success) sections[key] = parsed.data;
    }
  }

  const size: SlideSize = raw.size === '4:3' ? '4:3' : '16:9';
  const title = typeof raw.title === 'string' ? raw.title : undefined;
  const css = typeof raw.css === 'string' ? raw.css : undefined;
  const cover =
    typeof raw.cover === 'string' && SLIDE_ID_PATTERN.test(raw.cover) ? raw.cover : undefined;

  return {
    v: 5,
    size,
    ...(title ? { title } : {}),
    ...(css ? { css } : {}),
    ...(Object.keys(faces).length > 0 ? { faces } : {}),
    ...(Object.keys(sections).length > 0 ? { sections } : {}),
    ...(cover ? { cover } : {}),
    slides,
  };
}

/** Converts a `SlidesDeck` into a concise, complete representation for the AI model on `artifact_read`. */
export function deckToModel(content: SlidesDeck): string {
  const deck = normalizeDeck(content);
  const dims = slideDimensions(deck.size);
  const lines: string[] = [
    `# Deck: ${deck.title ?? 'Untitled'} (${deck.size}, ${dims.width}x${dims.height}, ${deck.slides.length} slide${deck.slides.length === 1 ? '' : 's'})`,
  ];

  if (deck.cover) lines.push(`Cover slide: ${deck.cover}`);

  if (deck.faces && Object.keys(deck.faces).length > 0) {
    const faceList = Object.entries(deck.faces)
      .map(([key, face]) => `${key}: ${face.family}${face.href ? ` (${face.href})` : ''}`)
      .join(', ');

    lines.push(`Faces: ${faceList}`);
  }

  if (deck.sections && Object.keys(deck.sections).length > 0) {
    const sectionList = Object.entries(deck.sections)
      .map(([key, section]) => `${key} (starts at ${section.start}): ${section.description}`)
      .join(' | ');

    lines.push(`Sections: ${sectionList}`);
  }

  if (deck.css?.trim()) {
    lines.push('', '## Shared deck.css', '```css', deck.css.trim(), '```');
  }

  lines.push('', '## Slides (in deck order)');

  deck.slides.forEach((slide, index) => {
    const flags: string[] = [];
    const transition = resolveSlideTransition(slide);

    if (transition !== 'none') flags.push(`transition=${transition}`);
    if (isSlideSkipped(slide)) flags.push('skipped');
    if (slide.section) flags.push(`section="${slide.section}"`);

    const meta = flags.length ? ` [${flags.join(', ')}]` : '';
    const notes = extractSpeakerNotes(slide);

    lines.push(
      '',
      `### ${index + 1}. id="${slide.id}"${meta}`,
      '```html',
      slide.html.trim(),
      '```',
    );

    if (notes) {
      lines.push(`Speaker notes: ${notes}`);
    }
  });

  return lines.join('\n');
}

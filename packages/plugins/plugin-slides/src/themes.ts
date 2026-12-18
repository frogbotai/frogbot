import type { SlideFace, SlidesDeck } from './schema.js';
import { SLIDE_LIMITS } from './schema.js';
import type { SlideThemeLook } from './theme-presets.js';

export { CURATED_GOOGLE_FONTS, SLIDE_THEMES, type SlideThemeLook } from './theme-presets.js';

export type RgbColor = { r: number; g: number; b: number };

export function parseHexColor(input: string): RgbColor | null {
  const clean = input.trim().replace(/^#/, '');

  if (/^[0-9a-f]{3}$/i.test(clean)) {
    return {
      r: Number.parseInt(clean[0] + clean[0], 16),
      g: Number.parseInt(clean[1] + clean[1], 16),
      b: Number.parseInt(clean[2] + clean[2], 16),
    };
  }

  if (/^[0-9a-f]{6}$/i.test(clean)) {
    return {
      r: Number.parseInt(clean.slice(0, 2), 16),
      g: Number.parseInt(clean.slice(2, 4), 16),
      b: Number.parseInt(clean.slice(4, 6), 16),
    };
  }

  return null;
}

export function normalizeHex(input: string): string | null {
  const rgb = parseHexColor(input);

  if (!rgb) return null;

  return `#${rgb.r.toString(16).padStart(2, '0')}${rgb.g.toString(16).padStart(2, '0')}${rgb.b.toString(16).padStart(2, '0')}`;
}

export function parseCssColorToHex(input: string): string | null {
  const direct = normalizeHex(input);
  if (direct) return direct;

  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i.exec(input.trim());
  if (!rgbMatch) return null;

  const r = Math.min(255, Number.parseInt(rgbMatch[1], 10));
  const g = Math.min(255, Number.parseInt(rgbMatch[2], 10));
  const b = Math.min(255, Number.parseInt(rgbMatch[3], 10));

  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function relativeLuminance({ r, g, b }: RgbColor): number {
  const channel = (value: number) => {
    const s = value / 255;

    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };

  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** Calculates WCAG 2.1 contrast ratio between two hex colors (1.0 – 21.0). */
export function contrastRatio(foregroundHex: string, backgroundHex: string): number | null {
  const fg = parseHexColor(foregroundHex);
  const bg = parseHexColor(backgroundHex);

  if (!fg || !bg) return null;

  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);

  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Adjusts a foreground color toward darker or lighter shades until it reaches the target WCAG
 * contrast ratio against `backgroundHex` ("Use a readable shade" in Claude Slides).
 */
export function suggestReadableShade(
  foregroundHex: string,
  backgroundHex: string,
  targetRatio = 4.5,
): string {
  const fg = parseHexColor(foregroundHex);
  const bg = parseHexColor(backgroundHex);

  if (!fg || !bg) return foregroundHex;

  const current = contrastRatio(foregroundHex, backgroundHex) ?? 1;
  if (current >= targetRatio) return normalizeHex(foregroundHex) ?? foregroundHex;

  const bgLum = relativeLuminance(bg);
  const darken = bgLum > 0.35;

  for (let step = 1; step <= 24; step += 1) {
    const t = step / 24;
    const candidate: RgbColor = darken
      ? {
          r: Math.round(fg.r * (1 - t)),
          g: Math.round(fg.g * (1 - t)),
          b: Math.round(fg.b * (1 - t)),
        }
      : {
          r: Math.round(fg.r + (255 - fg.r) * t),
          g: Math.round(fg.g + (255 - fg.g) * t),
          b: Math.round(fg.b + (255 - fg.b) * t),
        };

    const hex = `#${candidate.r.toString(16).padStart(2, '0')}${candidate.g.toString(16).padStart(2, '0')}${candidate.b.toString(16).padStart(2, '0')}`;

    if ((contrastRatio(hex, backgroundHex) ?? 1) >= targetRatio) {
      return hex;
    }
  }

  return darken ? '#111827' : '#f8fafc';
}

export type DeckColorUsage = {
  hex: string;
  count: number;
};

const HEX_TOKEN_REGEX = /#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi;

/** Extracts every distinct hex color used across `deck.css` and every slide, sorted by usage count. */
export function extractDeckColors(deck: SlidesDeck): {
  colors: DeckColorUsage[];
  tooMany: boolean;
} {
  const counts = new Map<string, number>();

  const scan = (text: string | undefined) => {
    if (!text) return;

    let match: RegExpExecArray | null;
    HEX_TOKEN_REGEX.lastIndex = 0;

    while ((match = HEX_TOKEN_REGEX.exec(text)) !== null) {
      const hex = normalizeHex(match[0]);
      if (hex) counts.set(hex, (counts.get(hex) ?? 0) + 1);
    }
  };

  scan(deck.css);

  for (const slide of deck.slides) scan(slide.html);

  const colors = [...counts.entries()]
    .map(([hex, count]) => ({ hex, count }))
    .sort((a, b) => b.count - a.count);

  return {
    colors,
    tooMany: colors.length > SLIDE_LIMITS.maxDistinctColors,
  };
}

/** Replaces every occurrence of `fromHex` with `toHex` across `deck.css` and all slides. */
export function replaceDeckColor(deck: SlidesDeck, fromHex: string, toHex: string): SlidesDeck {
  const normalizedFrom = normalizeHex(fromHex);
  const normalizedTo = normalizeHex(toHex);

  if (!normalizedFrom || !normalizedTo || normalizedFrom === normalizedTo) return deck;

  const replaceIn = (value: string): string =>
    value.replace(HEX_TOKEN_REGEX, (token) =>
      normalizeHex(token) === normalizedFrom ? normalizedTo : token,
    );

  return {
    ...deck,
    ...(deck.css ? { css: replaceIn(deck.css) } : {}),
    slides: deck.slides.map((slide) => ({
      ...slide,
      html: replaceIn(slide.html),
    })),
  };
}

function faceKey(family: string): string {
  return family
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function upsertCssVar(css: string, name: string, value: string): string {
  const re = new RegExp(
    `(${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:\\s*)([^;}\\n]+)`,
    'g',
  );

  if (re.test(css)) {
    return css.replace(re, `$1${value}`);
  }

  if (/:root\s*\{/.test(css)) {
    return css.replace(/:root\s*\{/, `:root {\n  ${name}: ${value};`);
  }

  return `:root {\n  ${name}: ${value};\n}\n\n${css}`;
}

/** Applies a curated `SlideThemeLook` deck-wide, updating CSS tokens and `deck.faces`. */
export function applyThemeLook(deck: SlidesDeck, theme: SlideThemeLook): SlidesDeck {
  let css = deck.css ?? '';
  const { palette } = theme;
  const vars: Array<[string, string]> = [
    ['--bg', palette.bg],
    ['--bg-dark', palette.bgDark],
    ['--surface', palette.surface],
    ['--ink', palette.ink],
    ['--ink-muted', palette.inkMuted],
    ['--ink-on-dark', palette.inkOnDark],
    ['--ink-on-dark-muted', palette.inkOnDarkMuted],
    ['--accent', palette.accent],
    ['--accent-soft', palette.accentSoft],
    ['--line', palette.line],
    ['--font-display', `'${theme.displayFont.family}', system-ui, sans-serif`],
    ['--font-body', `'${theme.bodyFont.family}', system-ui, sans-serif`],
  ];

  for (const [varName, value] of vars) {
    css = upsertCssVar(css, varName, value);
  }

  if (!/font-family\s*:\s*var\(--font-body\)/.test(css)) {
    css += `\nsection { background: var(--bg); color: var(--ink); font-family: var(--font-body); }\nh1, h2, h3 { font-family: var(--font-display); }\n`;
  }

  const nextFaces: Record<string, SlideFace> = {
    ...(deck.faces ?? {}),
    [faceKey(theme.displayFont.family)]: theme.displayFont,
    [faceKey(theme.bodyFont.family)]: theme.bodyFont,
  };

  const slides = deck.slides.map((slide, index) => {
    const isCoverOrDark =
      index === 0 ||
      /class=["'][^"']*slide-dark/.test(slide.html) ||
      /background\s*:\s*#(?:0|1|2)[0-9a-f]{5}/i.test(slide.html.slice(0, 260));

    const targetBg = isCoverOrDark ? palette.bgDark : palette.bg;
    const targetInk = isCoverOrDark ? palette.inkOnDark : palette.ink;

    const updatedHtml = slide.html.replace(
      /(<section\b[^>]*\bstyle=["'])([^"']*)(["'])/i,
      (_full, prefix: string, styleBody: string, suffix: string) => {
        let next = styleBody;

        if (/background(?:-color)?\s*:\s*#[0-9a-f]{3,6}/i.test(next)) {
          next = next.replace(
            /background(?:-color)?\s*:\s*#[0-9a-f]{3,6}/i,
            `background:${targetBg}`,
          );
        }

        if (/(?:^|;)\s*color\s*:\s*#[0-9a-f]{3,6}/i.test(next)) {
          next = next.replace(/((?:^|;)\s*color\s*:\s*)#[0-9a-f]{3,6}/i, `$1${targetInk}`);
        }

        return `${prefix}${next}${suffix}`;
      },
    );

    return { ...slide, html: updatedHtml };
  });

  return {
    ...deck,
    css,
    faces: nextFaces,
    slides,
  };
}

/** Updates heading or body font family deck-wide and registers the face in `deck.faces`. */
export function replaceDeckFont(
  deck: SlidesDeck,
  slot: 'display' | 'body',
  face: SlideFace,
): SlidesDeck {
  const varName = slot === 'display' ? '--font-display' : '--font-body';
  const stack = `'${face.family}', system-ui, sans-serif`;
  let css = upsertCssVar(deck.css ?? '', varName, stack);

  if (slot === 'display' && !/h1,\s*h2,\s*h3/.test(css)) {
    css += `\nh1, h2, h3 { font-family: var(--font-display); }\n`;
  } else if (slot === 'body' && !/section\s*\{[^}]*font-family/.test(css)) {
    css += `\nsection { font-family: var(--font-body); }\n`;
  }

  return {
    ...deck,
    css,
    faces: {
      ...(deck.faces ?? {}),
      [faceKey(face.family)]: face,
    },
  };
}

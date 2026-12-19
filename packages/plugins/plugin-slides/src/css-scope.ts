import { SLIDE_LIMITS } from './schema.js';

/** Strips unsafe CSS constructs (`@import`, `expression()`, `javascript:`, external `url()`). */
export function sanitizeDeckCss(rawCss: string | undefined): string {
  if (!rawCss) return '';

  return rawCss
    .slice(0, SLIDE_LIMITS.maxDeckCssLength)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@import\b[^;]*;?/gi, '')
    .replace(/@charset\b[^;]*;?/gi, '')
    .replace(/expression\s*\([^)]*\)/gi, 'none')
    .replace(/javascript\s*:/gi, '')
    .replace(/vbscript\s*:/gi, '')
    .replace(/-moz-binding\s*:[^;}\n]+;?/gi, '')
    .replace(/behavior\s*:[^;}\n]+;?/gi, '')
    .replace(
      /url\s*\(\s*(['"]?)\s*(?!#|\/_blob\/|\/api\/|data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml))[^)]*\1\s*\)/gi,
      'none',
    );
}

function splitTopLevelRules(
  css: string,
): Array<{ prelude: string; body: string; atRule: boolean }> {
  const blocks: Array<{ prelude: string; body: string; atRule: boolean }> = [];
  let cursor = 0;

  while (cursor < css.length) {
    while (cursor < css.length && /\s/.test(css[cursor])) cursor += 1;

    if (cursor >= css.length) break;

    const start = cursor;
    let bracePos = -1;
    let semiPos = -1;

    while (cursor < css.length) {
      const ch = css[cursor];

      if (ch === '{') {
        bracePos = cursor;
        break;
      }

      if (ch === ';' && css[start] === '@') {
        semiPos = cursor;
        break;
      }

      cursor += 1;
    }

    if (semiPos !== -1) {
      cursor = semiPos + 1;
      continue;
    }

    if (bracePos === -1) break;

    const prelude = css.slice(start, bracePos).trim();
    let depth = 1;
    let pos = bracePos + 1;

    while (pos < css.length && depth > 0) {
      if (css[pos] === '{') depth += 1;
      else if (css[pos] === '}') depth -= 1;

      pos += 1;
    }

    const body = css.slice(bracePos + 1, Math.max(bracePos + 1, pos - 1));

    blocks.push({ prelude, body, atRule: prelude.startsWith('@') });
    cursor = pos;
  }

  return blocks;
}

function scopeSelectorList(selectorList: string, scopeSelector: string): string {
  return selectorList
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((selector) => {
      if (/^(?::root|html|body)$/i.test(selector)) {
        return scopeSelector;
      }

      if (/^section\b/i.test(selector)) {
        return `${scopeSelector} > ${selector}`;
      }

      return `${scopeSelector} ${selector}`;
    })
    .join(', ');
}

function scopeRulesInternal(css: string, scopeSelector: string): string {
  const blocks = splitTopLevelRules(css);
  const out: string[] = [];

  for (const block of blocks) {
    if (!block.atRule) {
      out.push(`${scopeSelectorList(block.prelude, scopeSelector)} { ${block.body} }`);
      continue;
    }

    const lower = block.prelude.toLowerCase();

    if (
      lower.startsWith('@keyframes') ||
      lower.startsWith('@-webkit-keyframes') ||
      lower.startsWith('@property')
    ) {
      out.push(`${block.prelude} { ${block.body} }`);
    } else if (lower.startsWith('@media') || lower.startsWith('@starting-style')) {
      if (/prefers-reduced-motion\s*:\s*reduce/i.test(lower)) continue;

      out.push(`${block.prelude} { ${scopeRulesInternal(block.body, scopeSelector)} }`);
    }
  }

  return out.join('\n');
}

/**
 * Sanitizes and scopes deck CSS to a specific slide container selector so rules never leak into
 * FrogBot's host chrome. Start with neutral typography and block containers so app classes
 * such as Payload's `.card` cannot impose a layout on the deck.
 */
export function scopeDeckCss(rawCss: string | undefined, scopeSelector: string): string {
  return `${scopeSelector} { font: 16px/normal system-ui, sans-serif; letter-spacing: normal; white-space: normal; text-align: left; }
${scopeSelector} :where(div[class], header[class], footer[class], section[class]) { all: revert; box-sizing: border-box; display: block; }
${scopeRulesInternal(sanitizeDeckCss(rawCss), scopeSelector)}`;
}

/** Strips unsafe constructs from an inline `style` attribute value. */
export function sanitizeInlineStyle(style: string): string {
  return style
    .replace(/expression\s*\([^)]*\)/gi, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/vbscript\s*:/gi, '')
    .replace(/behavior\s*:[^;]+;?/gi, '')
    .replace(/-moz-binding\s*:[^;]+;?/gi, '')
    .replace(
      /url\s*\(\s*(['"]?)\s*(?!#|\/_blob\/|\/api\/|data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml))[^)]*\1\s*\)/gi,
      'none',
    )
    .trim();
}

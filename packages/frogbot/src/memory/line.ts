import type { Memory } from './types.js';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };

const LINE_BREAKS = /[\n\v\f\r\u{85}\u{2028}\u{2029}]+/gu;

const HIDDEN = new RegExp(
  // eslint-disable-next-line no-control-regex, no-misleading-character-class -- these are the hidden characters it strips, one at a time
  '[\\0-\\x08\\x0E-\\x1F\\x7F-\\x84\\x86-\\x9F\\u00AD\\u034F\\u061C\\u115F\\u1160\\u17B4\\u17B5\\u180E\\u200B\\u200E\\u200F\\u202A-\\u202E\\u2060-\\u206F\\u3164\\uFEFF\\uFFA0\\uFFF9-\\uFFFB\\u{E0000}-\\u{E007F}\\u{E0100}-\\u{E01EF}]',
  'gu',
);

const STRAY_JOINERS =
  /[\u200C\u200D]{2,}|(?<![\p{L}\p{M}\p{N}\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F])[\u200C\u200D]|[\u200C\u200D](?![\p{L}\p{M}\p{N}\p{Extended_Pictographic}])/gu;

const VARIATION_RUNS = /([\uFE00-\uFE0F])[\uFE00-\uFE0F]+/gu;

/**
 * Removes hidden characters, such as zero-width, bidi, filler and Unicode tag characters. A single
 * ZWNJ or ZWJ between two visible characters stays, because Persian, Indic scripts and emoji
 * sequences need it; runs and stray joiners go. Runs of variation selectors keep only the first.
 */
export function stripHidden<T extends string | null | undefined>(value: T): T {
  if (typeof value !== 'string') return value;

  return value.replace(HIDDEN, '').replace(VARIATION_RUNS, '$1').replace(STRAY_JOINERS, '') as T;
}

function flatten(text: string): string {
  return stripHidden(text)
    .replace(LINE_BREAKS, ' ')
    .replace(/[&<>]/g, (char) => ESCAPES[char] ?? char);
}

/** A memory as one prompt line, `- [id] (scope, key) text`, with hidden characters removed, escaped, and line breaks folded to spaces. */
export function memoryLine(
  { id, key, scope, text }: Pick<Memory, 'id' | 'key' | 'scope' | 'text'>,
  { pinned = false }: { pinned?: boolean } = {},
): string {
  const shownKey = key ? flatten(key).trim() : '';
  const tags = [scope, ...(shownKey ? [shownKey] : []), ...(pinned ? ['pinned'] : [])];

  return `- [${flatten(id)}] (${tags.join(', ')}) ${flatten(text).trim()}`;
}

import type { Memory } from './types.js';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };

const LINE_BREAKS = /[\n\v\f\r\u{85}\u{2028}\u{2029}]+/gu;

const HIDDEN = new RegExp(
  // eslint-disable-next-line no-control-regex -- control characters are what this strips
  '[\\0-\\x08\\x0E-\\x1F\\x7F-\\x84\\x86-\\x9F\\u061C\\u180E\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF\\uFFF9-\\uFFFB\\u{E0000}-\\u{E007F}]',
  'gu',
);

/** Removes hidden characters, such as zero-width, bidi and Unicode tag characters. */
export function stripHidden<T extends string | null | undefined>(value: T): T {
  return (typeof value === 'string' ? value.replace(HIDDEN, '') : value) as T;
}

/** Removes hidden characters and escapes `&`, `<` and `>`, so saved text can't open or close a prompt tag. */
export function escapeMemoryText(text: string): string {
  return stripHidden(text).replace(/[&<>]/g, (char) => ESCAPES[char] ?? char);
}

function flatten(text: string): string {
  return escapeMemoryText(text.replace(LINE_BREAKS, ' '));
}

/** A memory as one prompt line, `- [id] (scope, key) text`, with hidden characters removed, escaped, and line breaks folded to spaces. */
export function memoryLine(
  { id, key, scope, text }: Pick<Memory, 'id' | 'key' | 'scope' | 'text'>,
  { pinned = false }: { pinned?: boolean } = {},
): string {
  const tags = [scope, ...(key ? [flatten(key)] : []), ...(pinned ? ['pinned'] : [])];

  return `- [${flatten(id)}] (${tags.join(', ')}) ${flatten(text)}`;
}

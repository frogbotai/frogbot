import type { Memory } from './types.js';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };

const LINE_BREAKS = /[\n\v\f\r\u{85}\u{2028}\u{2029}]+/gu;

const HIDDEN = new RegExp(
  // eslint-disable-next-line no-control-regex, no-misleading-character-class -- these are the hidden characters it strips, one at a time
  '[\\0-\\x08\\x0E-\\x1F\\x7F-\\x84\\x86-\\x9F\\u00AD\\u034F\\u061C\\u115F\\u1160\\u17B4\\u17B5\\u180B-\\u180F\\u200B\\u200E\\u200F\\u202A-\\u202E\\u2060-\\u206F\\u3164\\uFEFF\\uFFA0\\uFFF0-\\uFFFB\\u{1BCA0}-\\u{1BCA3}\\u{1D173}-\\u{1D17A}\\u{E0000}-\\u{E0FFF}]',
  'gu',
);

const JOINER_RUNS = /[\u200C\u200D]+/gu;

const VARIATION_RUNS = /([\uFE00-\uFE0F])[\uFE00-\uFE0F]+/gu;

const VARIATION = /[\uFE00-\uFE0F]/u;

const JOINS_AFTER = /[\p{L}\p{N}\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F]/u;

const JOINS_BEFORE = /[\p{L}\p{N}\p{Extended_Pictographic}]/u;

const MARK = /\p{M}/u;

function joinable(char: string | undefined, visible: RegExp): boolean {
  if (char === undefined) return false;

  return visible.test(char) || (MARK.test(char) && !VARIATION.test(char));
}

function stripJoiners(text: string): string {
  return text.replace(JOINER_RUNS, (run: string, offset: number) => {
    const before = [...text.slice(Math.max(0, offset - 2), offset)].at(-1);
    const after = [...text.slice(offset + run.length, offset + run.length + 2)][0];

    return run.length === 1 && joinable(before, JOINS_AFTER) && joinable(after, JOINS_BEFORE)
      ? run
      : '';
  });
}

function stripOnce(text: string): string {
  return stripJoiners(text.replace(HIDDEN, '')).replace(VARIATION_RUNS, '$1');
}

/**
 * Removes hidden characters, such as zero-width, bidi, filler and Unicode tag characters. A single
 * ZWNJ or ZWJ between two visible characters stays, because Persian, Indic scripts and emoji
 * sequences need it; runs and stray joiners go. Runs of variation selectors keep only the first.
 * It repeats until nothing changes, so stripping twice gives the same text.
 */
export function stripHidden<T extends string | null | undefined>(value: T): T {
  if (typeof value !== 'string') return value;

  let text: string = value;

  for (let next = stripOnce(text); next !== text; next = stripOnce(text)) text = next;

  return text as T;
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
  const shownKey = key ? flatten(key).trim() : '';
  const tags = [scope, ...(shownKey ? [shownKey] : []), ...(pinned ? ['pinned'] : [])];

  return `- [${flatten(id)}] (${tags.join(', ')}) ${flatten(text).trim()}`;
}

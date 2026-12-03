import type { Memory } from './types.js';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };

const LINE_BREAKS = /[\n\v\f\r\u{85}\u{2028}\u{2029}]+/gu;

/** Escapes `&`, `<` and `>`, so saved text can't open or close a prompt tag. */
export function escapeMemoryText(text: string): string {
  return text.replace(/[&<>]/g, (char) => ESCAPES[char] ?? char);
}

function flatten(text: string): string {
  return escapeMemoryText(text.replace(LINE_BREAKS, ' '));
}

/** A memory as one prompt line, `- [id] (scope, key) text`, escaped and with line breaks folded to spaces. */
export function memoryLine({
  id,
  key,
  scope,
  text,
}: Pick<Memory, 'id' | 'key' | 'scope' | 'text'>): string {
  const tags = key ? `${scope}, ${flatten(key)}` : scope;

  return `- [${flatten(id)}] (${tags}) ${flatten(text)}`;
}

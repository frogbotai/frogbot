import { parseFragment } from 'parse5';

/** Escapes text for HTML content. Quotes stay as they are. */
export function escapeText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Escapes text for a quoted HTML attribute. */
export function escapeAttr(value: string): string {
  return escapeText(value).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Turns every HTML entity in a piece of text into its character. */
export function decodeEntities(value: string): string {
  const [text] = parseFragment(value.replace(/</g, '&lt;')).childNodes;

  return text && 'value' in text ? text.value : '';
}

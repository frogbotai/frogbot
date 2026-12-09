/** The most characters of an Office file's text a model gets, before the note that says what was cut. */
export const MAX_OFFICE_TEXT_CHARS = 60_000;

/**
 * Room for the note `limitText` adds after the cut, filename included, so a field that stores the
 * limited text can hold every result.
 */
export const OFFICE_TEXT_NOTE_CHARS = 1_000;

const counts = new Intl.NumberFormat('en-US');

export function formatCount(count: number): string {
  return counts.format(count);
}

/**
 * Where to cut `text` to keep at most `max` characters: at a line break in the last tenth before
 * the cap, otherwise at the cap, moved back one when it would split a surrogate pair.
 */
export function cutIndex(text: string, max: number): number {
  const lineBreak = text.lastIndexOf('\n', max);

  if (lineBreak >= max * 0.9) return lineBreak;

  const code = text.charCodeAt(max - 1);

  return code >= 0xd800 && code <= 0xdbff ? max - 1 : max;
}

export function limitText({ text, filename }: { text: string; filename: string }): string {
  if (text.length <= MAX_OFFICE_TEXT_CHARS) return text;

  const kept = text.slice(0, cutIndex(text, MAX_OFFICE_TEXT_CHARS));
  const note = `[${filename}: showing the first ${formatCount(kept.length)} of ${formatCount(text.length)} characters]`;

  return `${kept}\n${note}`;
}

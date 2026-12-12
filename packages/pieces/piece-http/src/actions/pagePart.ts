/** The most UTF-8 bytes a part's content takes once JSON-escaped, so one result stays under the tool output cap. */
export const MAX_PART_JSON_BYTES = 45 * 1024;

const dataImage = /data:image\/[\w.+-]+;base64,/gi;
const base64Char = /[A-Za-z0-9+/]/;
const WRAPPED_LINE_LENGTH = 60;

function base64End(text: string, start: number): number {
  let index = start;

  for (;;) {
    const lineStart = index;

    while (index < text.length && base64Char.test(text[index])) index += 1;

    if (text[index] === '=') {
      while (text[index] === '=') index += 1;

      return index;
    }

    if (index - lineStart < WRAPPED_LINE_LENGTH) return index;

    let next = index;

    if (text[next] === '\r') next += 1;
    if (text[next] !== '\n') return index;
    next += 1;

    while (text[next] === ' ' || text[next] === '\t') next += 1;

    if (!base64Char.test(text[next] ?? '')) return index;
    index = next;
  }
}

/** Removes `data:image/...;base64,...` URIs, base64 wrapped across full-length lines included. */
export function withoutDataImages(text: string): string {
  let result = '';
  let last = 0;

  for (const match of text.matchAll(dataImage)) {
    if (match.index < last) continue;
    result += text.slice(last, match.index);
    last = base64End(text, match.index + match[0].length);
  }

  return result + text.slice(last);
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

function jsonBytes(text: string): number {
  return Buffer.byteLength(JSON.stringify(text), 'utf8');
}

function fittingLength(text: string, max: number): number {
  if (jsonBytes(text.slice(0, max)) <= MAX_PART_JSON_BYTES) return max;

  let low = 0;
  let high = max;

  while (low < high) {
    const middle = Math.ceil((low + high) / 2);

    if (jsonBytes(text.slice(0, middle)) <= MAX_PART_JSON_BYTES) low = middle;
    else high = middle - 1;
  }

  return low;
}

export function pagePart({
  text,
  offset,
  maxCharacters,
}: {
  text: string;
  offset: number;
  maxCharacters: number;
}): { content: string; nextOffset?: number } {
  if (offset > 0 && offset >= text.length) {
    throw new Error(
      `offset ${offset} is past the end of the page, which has ${text.length} characters.`,
    );
  }

  const rest = text.slice(offset);
  const max = fittingLength(rest, Math.min(maxCharacters, rest.length));

  const end = max >= rest.length ? rest.length : cutIndex(rest, max) || Math.min(2, rest.length);

  if (end >= rest.length) return { content: rest };

  return { content: rest.slice(0, end), nextOffset: offset + end };
}

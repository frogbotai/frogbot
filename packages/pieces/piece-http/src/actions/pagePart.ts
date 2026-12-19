/** The most UTF-8 bytes a part's content takes once JSON-escaped, so one result stays under the tool output cap. */
export const MAX_PART_JSON_BYTES = 45 * 1024;

const dataImage = /data:image\/[\w.+-]+;base64,/gi;
const base64Char = /[A-Za-z0-9+/]/;
const WRAP_WIDTHS = new Set([64, 76]);

function runEnd(text: string, start: number): number {
  let index = start;

  while (index < text.length && base64Char.test(text[index])) index += 1;

  return index;
}

function paddingEnd(text: string, index: number): number {
  let end = index;

  while (text[end] === '=') end += 1;

  return end;
}

function nextLineStart(text: string, index: number): number | undefined {
  let next = index;

  if (text[next] === '\r') next += 1;
  if (text[next] !== '\n') return undefined;
  next += 1;

  while (text[next] === ' ' || text[next] === '\t') next += 1;

  return next;
}

function base64End(text: string, start: number): number {
  let index = runEnd(text, start);
  const width = index - start;

  if (text[index] === '=' || !WRAP_WIDTHS.has(width)) return paddingEnd(text, index);

  for (;;) {
    const next = nextLineStart(text, index);

    if (next === undefined) return index;

    const end = runEnd(text, next);
    const after = text[end];
    const length = end - next;

    if (length === width && (after === '\r' || after === '\n')) {
      index = end;
      continue;
    }

    if (length === 0 || length > width) return index;
    if (after === undefined || after === '=' || /[)"'>\]]/.test(after)) {
      return paddingEnd(text, end);
    }

    return index;
  }
}

/** Removes `data:image/...;base64,...` URIs, base64 wrapped at 64 or 76 characters included. */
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

function fittingLength(text: string, max: number, maxBytes: number): number {
  if (jsonBytes(text.slice(0, max)) <= maxBytes) return max;

  let low = 0;
  let high = max;

  while (low < high) {
    const middle = Math.ceil((low + high) / 2);

    if (jsonBytes(text.slice(0, middle)) <= maxBytes) low = middle;
    else high = middle - 1;
  }

  return low;
}

export function pagePart({
  text,
  offset,
  maxCharacters,
  maxBytes = MAX_PART_JSON_BYTES,
}: {
  text: string;
  offset: number;
  maxCharacters: number;
  maxBytes?: number;
}): { content: string; nextOffset?: number } {
  if (offset > 0 && offset >= text.length) {
    throw new Error(
      `offset ${offset} is past the end of the page, which has ${text.length} characters.`,
    );
  }

  const rest = text.slice(offset);
  const max = fittingLength(rest, Math.min(maxCharacters, rest.length), maxBytes);

  const end = max >= rest.length ? rest.length : cutIndex(rest, max) || Math.min(2, rest.length);

  if (end >= rest.length) return { content: rest };

  return { content: rest.slice(0, end), nextOffset: offset + end };
}

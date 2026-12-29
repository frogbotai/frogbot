import { MAX_TOOL_OUTPUT_BYTES, MAX_TOOL_OUTPUT_LINES } from '../../agents/tools.js';

const RESERVED_LINES = 8;
const RESERVED_BYTES = 1024;

/** How much command output the model sees, under core's default `maxOutput`. */
export const OUTPUT_LIMITS = {
  lines: MAX_TOOL_OUTPUT_LINES - RESERVED_LINES,
  bytes: MAX_TOOL_OUTPUT_BYTES - RESERVED_BYTES,
};

const ANSI =
  // eslint-disable-next-line no-control-regex -- terminal escape sequences start with ESC
  /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g;

/** Drops terminal colours and the lines a progress bar overwrote with `\r`, keeping what a terminal would show. */
export function cleanOutput(text: string): string {
  return text
    .replace(ANSI, '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => {
      const shown = line.replace(/\r+$/, '');

      return shown.slice(shown.lastIndexOf('\r') + 1);
    })
    .join('\n');
}

const bytesOf = (text: string) => Buffer.byteLength(text, 'utf8');

function utf8Head(text: string, max: number): string {
  const buffer = Buffer.from(text, 'utf8');
  let end = Math.min(max, buffer.length);

  while (end > 0 && (buffer[end] & 0b1100_0000) === 0b1000_0000) end -= 1;

  return buffer.subarray(0, end).toString('utf8');
}

function utf8Tail(text: string, max: number): string {
  const buffer = Buffer.from(text, 'utf8');
  let start = Math.max(0, buffer.length - max);

  while (start < buffer.length && (buffer[start] & 0b1100_0000) === 0b1000_0000) start += 1;

  return buffer.subarray(start).toString('utf8');
}

type Kept = { lines: string[]; whole: number; rest?: string };

function keepStart(lines: string[], maxLines: number, maxBytes: number): Kept {
  const kept: string[] = [];
  let bytes = 0;

  for (const line of lines) {
    const size = bytesOf(line) + 1;

    if (kept.length >= maxLines) break;

    if (bytes + size > maxBytes) {
      if (kept.length > 0) break;

      const head = utf8Head(line, maxBytes);

      return { lines: [head], whole: 0, rest: line.slice(head.length) };
    }

    kept.push(line);
    bytes += size;
  }

  return { lines: kept, whole: kept.length };
}

function keepEnd(lines: string[], maxLines: number, maxBytes: number): Kept {
  const kept: string[] = [];
  let bytes = 0;

  for (const line of [...lines].reverse()) {
    const size = bytesOf(line) + 1;

    if (kept.length >= maxLines) break;

    if (bytes + size > maxBytes) {
      if (kept.length === 0) kept.push(utf8Tail(line, maxBytes));

      break;
    }

    kept.push(line);
    bytes += size;
  }

  return { lines: kept.reverse(), whole: kept.length };
}

export type CutOutput = { text: string; truncated: boolean };

type CutArgs = { where?: string; limits?: { lines: number; bytes: number } };

function linesOf(text: string): string[] {
  const lines = text.split('\n');

  if (text.endsWith('\n')) lines.pop();

  return lines;
}

function joined(head: Kept, tail: Kept, count: number, where: string | undefined): CutOutput {
  const first = head.lines.length;
  const last = count - tail.lines.length + 1;
  const saved = where ? `full output in ${where}` : 'full output not saved';
  const marker = `[… showing lines 1-${first} and ${last}-${count} of ${count}; ${saved} …]`;

  return { text: [...head.lines, marker, ...tail.lines].join('\n'), truncated: true };
}

/**
 * Cuts text over `limits` to its first and last half of each, with a marker between them, so a failed build shows
 * both how it started and the error it ended with. `where` names the file that holds the full text.
 */
export function cutOutput(text: string, { where, limits = OUTPUT_LIMITS }: CutArgs): CutOutput {
  const lines = linesOf(text);

  if (lines.length <= limits.lines && bytesOf(text) <= limits.bytes) {
    return { text, truncated: false };
  }

  const head = keepStart(lines, Math.ceil(limits.lines / 2), Math.floor(limits.bytes / 2));
  const rest = [
    ...(head.rest === undefined ? [] : [head.rest]),
    ...lines.slice(head.whole + (head.rest === undefined ? 0 : 1)),
  ];

  const tail = keepEnd(rest, Math.floor(limits.lines / 2), Math.floor(limits.bytes / 2));

  return joined(head, tail, lines.length, where);
}

/**
 * The same cut for output too long to hold whole: `head` is its start, `tail` its end, and `count` how many lines
 * it has in all.
 */
export function cutApart(
  { head, tail, count }: { head: string; tail: string; count: number },
  { where, limits = OUTPUT_LIMITS }: CutArgs,
): CutOutput {
  return joined(
    keepStart(linesOf(head), Math.ceil(limits.lines / 2), Math.floor(limits.bytes / 2)),
    keepEnd(linesOf(tail), Math.floor(limits.lines / 2), Math.floor(limits.bytes / 2)),
    count,
    where,
  );
}

/** What is left to show: bytes and lines. */
export type OutputBudget = { lines: number; bytes: number };

/**
 * The longest start of `data` that fits `budget`, ending after a newline when one fits and never inside a UTF-8
 * character, and what is left of the budget after it.
 */
export function takeWithin(
  data: Uint8Array,
  budget: OutputBudget,
): { taken: Uint8Array; left: OutputBudget } {
  let lines = 0;
  let lastLineEnd = 0;
  let end = 0;

  while (end < data.byteLength && end < budget.bytes) {
    if (data[end] === 0x0a) {
      lines += 1;
      lastLineEnd = end + 1;

      if (lines >= budget.lines) {
        end += 1;
        break;
      }
    }

    end += 1;
  }

  if (end < data.byteLength && lastLineEnd > 0) end = lastLineEnd;

  const cut = end;

  while (end > 0 && end < data.byteLength && (data[end] & 0b1100_0000) === 0b1000_0000) end -= 1;

  if (end === 0) end = cut;

  const taken = data.subarray(0, end);
  let takenLines = 0;

  for (const byte of taken) if (byte === 0x0a) takenLines += 1;

  return {
    taken,
    left: { lines: budget.lines - takenLines, bytes: budget.bytes - end },
  };
}

const ESCAPE_SEARCH_BYTES = 256;

// eslint-disable-next-line no-control-regex -- the start of a terminal escape sequence that hasn't ended yet
const UNFINISHED_ESCAPE = /^\u001b(?:\[[0-?]*[ -/]*|\][^\u0007\u001b]*\u001b?)?$/;

function utf8Start(data: Uint8Array, end: number): number {
  for (let at = end - 1; at >= Math.max(0, end - 4); at -= 1) {
    const byte = data[at];

    if ((byte & 0b1100_0000) === 0b1000_0000) continue;

    const size = byte >= 0b1111_0000 ? 4 : byte >= 0b1110_0000 ? 3 : byte >= 0b1100_0000 ? 2 : 1;

    return at + size > end ? at : end;
  }

  return end;
}

/**
 * Where to stop showing `data[0, end)` so the page doesn't end inside a UTF-8 character or a terminal escape
 * sequence: the unfinished part starts the next page instead.
 */
export function unsplitEnd(data: Uint8Array, end: number): number {
  const whole = utf8Start(data, end);
  const from = Math.max(0, whole - ESCAPE_SEARCH_BYTES);
  const escape = data.subarray(from, whole).lastIndexOf(0x1b);

  if (escape === -1) return whole;

  const start = from + escape;
  const rest = Buffer.from(data.subarray(start, whole)).toString('latin1');

  return UNFINISHED_ESCAPE.test(rest) ? start : whole;
}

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
    .map((line) => line.slice(line.lastIndexOf('\r') + 1))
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

/**
 * Cuts text over `limits` to its first and last half of each, with a marker between them, so a failed build shows
 * both how it started and the error it ended with. `where` names the file that holds the full text.
 */
export function cutOutput(
  text: string,
  { where, limits = OUTPUT_LIMITS }: { where?: string; limits?: { lines: number; bytes: number } },
): CutOutput {
  const lines = text.split('\n');

  if (text.endsWith('\n')) lines.pop();

  if (lines.length <= limits.lines && bytesOf(text) <= limits.bytes) {
    return { text, truncated: false };
  }

  const head = keepStart(lines, Math.ceil(limits.lines / 2), Math.floor(limits.bytes / 2));
  const rest = [
    ...(head.rest === undefined ? [] : [head.rest]),
    ...lines.slice(head.whole + (head.rest === undefined ? 0 : 1)),
  ];

  const tail = keepEnd(rest, Math.floor(limits.lines / 2), Math.floor(limits.bytes / 2));

  const first = head.lines.length;
  const last = lines.length - tail.lines.length + 1;
  const saved = where ? `full output in ${where}` : 'full output not saved';
  const marker = `[… showing lines 1-${first} and ${last}-${lines.length} of ${lines.length}; ${saved} …]`;

  return { text: [...head.lines, marker, ...tail.lines].join('\n'), truncated: true };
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

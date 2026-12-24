/** Where a match starts and ends in the file's text. */
export type Match = { start: number; end: number };

/** Curly quotes, dashes and odd spaces as their plain forms, one character for one, so offsets still line up. */
export function normalise(text: string): string {
  return text
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[“”„‟]/g, '"')
    .replace(/[‐‑‒–—―−]/g, '-')
    .replace(/[\u00A0\u2002-\u200A\u202F\u205F\u3000]/g, ' ');
}

function occurrences(text: string, search: string): Match[] {
  const found: Match[] = [];
  let at = text.indexOf(search);

  while (at !== -1) {
    found.push({ start: at, end: at + search.length });
    at = text.indexOf(search, at + search.length);
  }

  return found;
}

type Line = { start: number; end: number; text: string; contentEnd: number; newline: boolean };

function linesOf(text: string): Line[] {
  return [...text.matchAll(/[^\n]*(?:\n|$)/g)]
    .filter((found) => found[0] !== '')
    .map((found) => {
      const newline = found[0].endsWith('\n');
      const line = newline ? found[0].slice(0, -1) : found[0];

      return {
        start: found.index,
        end: found.index + found[0].length,
        text: line,
        contentEnd: found.index + line.length - (line.endsWith('\r') ? 1 : 0),
        newline,
      };
    });
}

function lineOccurrences(text: string, search: string): Match[] {
  const withNewline = search.endsWith('\n');
  const wanted = search.split('\n');

  if (withNewline) wanted.pop();

  const same = (a: string, b: string) => normalise(a.trimEnd()) === normalise(b.trimEnd());
  const lines = linesOf(text);
  const found: Match[] = [];

  for (let index = 0; index + wanted.length <= lines.length; index += 1) {
    const run = lines.slice(index, index + wanted.length);
    const [first] = run;
    const last = run.at(-1);

    if (!first || !last || !run.every((line, at) => same(line.text, wanted[at] ?? ''))) continue;
    if (withNewline && !last.newline) continue;

    const match = { start: first.start, end: withNewline ? last.end : last.contentEnd };

    if (!found.some((other) => other.end > match.start && other.start < match.end)) {
      found.push(match);
    }
  }

  return found;
}

/**
 * Where `search` is in `text`: exactly, else with quotes, dashes and spaces normalised, else line by line ignoring
 * trailing whitespace. The first way that finds anything wins.
 */
export function findMatches(text: string, search: string): Match[] {
  const exact = occurrences(text, search);

  if (exact.length) return exact;

  const loose = occurrences(normalise(text), normalise(search));

  if (loose.length) return loose;

  return lineOccurrences(text, search);
}

function bigrams(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  const plain = normalise(text).replace(/\s+/g, ' ').trim();

  for (let at = 0; at < plain.length - 1; at += 1) {
    const pair = plain.slice(at, at + 2);

    counts.set(pair, (counts.get(pair) ?? 0) + 1);
  }

  return counts;
}

function likeness(a: Map<string, number>, b: Map<string, number>, sizes: number): number {
  let shared = 0;

  for (const [pair, count] of a) shared += Math.min(count, b.get(pair) ?? 0);

  return sizes === 0 ? 0 : (2 * shared) / sizes;
}

const MIN_LIKENESS = 0.5;

const MAX_HINT_LINES = 20;

/**
 * The lines of `text` most like `search`, numbered from 1, for a refused edit to show: the window of the same
 * number of lines that shares the most character pairs with it, or `undefined` when nothing is close.
 */
export function closestLines(text: string, search: string): string | undefined {
  const lines = text.split(/\r?\n/);
  const wanted = search
    .replace(/\r\n/g, '\n')
    .replace(/\n$/, '')
    .split('\n')
    .slice(0, MAX_HINT_LINES);

  const size = Math.max(1, Math.min(wanted.length, lines.length));
  const target = bigrams(wanted.join('\n'));
  const targetSize = [...target.values()].reduce((sum, count) => sum + count, 0);
  let best: { at: number; score: number } | undefined;

  for (let at = 0; at + size <= lines.length; at += 1) {
    const window = bigrams(lines.slice(at, at + size).join('\n'));
    const windowSize = [...window.values()].reduce((sum, count) => sum + count, 0);
    const score = likeness(target, window, targetSize + windowSize);

    if (!best || score > best.score) best = { at, score };
  }

  if (!best || best.score < MIN_LIKENESS) return undefined;

  const { at } = best;

  return lines
    .slice(at, at + size)
    .map((line, index) => `${at + index + 1}: ${line}`)
    .join('\n');
}

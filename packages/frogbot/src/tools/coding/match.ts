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

function pairsOf(line: string): string[] {
  const plain = normalise(line).replace(/\s+/g, ' ').trim();

  return Array.from({ length: Math.max(0, plain.length - 1) }, (_, at) => plain.slice(at, at + 2));
}

class SharedPairs {
  private readonly target = new Map<string, number>();
  private readonly seen = new Map<string, number>();
  private readonly targetSize: number;
  private size = 0;
  private shared = 0;

  constructor(wanted: string[]) {
    const pairs = wanted.flatMap(pairsOf);

    for (const pair of pairs) this.target.set(pair, (this.target.get(pair) ?? 0) + 1);

    this.targetSize = pairs.length;
  }

  move(pairs: string[], by: 1 | -1): void {
    this.size += by * pairs.length;

    for (const pair of pairs) {
      const most = this.target.get(pair);

      if (most === undefined) continue;

      const before = this.seen.get(pair) ?? 0;

      this.seen.set(pair, before + by);
      this.shared += Math.min(before + by, most) - Math.min(before, most);
    }
  }

  get likeness(): number {
    const sizes = this.targetSize + this.size;

    return sizes === 0 ? 0 : (2 * this.shared) / sizes;
  }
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
  const shared = new SharedPairs(wanted);
  const window: string[][] = [];
  let best: { at: number; score: number } | undefined;

  for (const [index, line] of lines.entries()) {
    const pairs = pairsOf(line);

    window.push(pairs);
    shared.move(pairs, 1);

    if (window.length > size) shared.move(window.shift() ?? [], -1);
    if (window.length < size) continue;

    const score = shared.likeness;

    if (!best || score > best.score) best = { at: index - size + 1, score };
  }

  if (!best || best.score < MIN_LIKENESS) return undefined;

  const { at } = best;

  return lines
    .slice(at, at + size)
    .map((line, index) => `${at + index + 1}: ${line}`)
    .join('\n');
}

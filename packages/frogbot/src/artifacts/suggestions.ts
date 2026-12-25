import type { ArtifactSuggestion, ArtifactSuggestionAnchor } from './types.js';

/** A span of a text artifact's content, by character offset. `start === end` is a point. */
export type TextRange = { start: number; end: number };

/** A change to a text artifact's content: the text in `start`..`end` becomes `change`. */
export type TextChange = TextRange & { change: string };

/** Where a suggestion's anchor lands in the content, or why it lands nowhere. */
export type SuggestionPlace = TextRange | { orphaned: string };

const ANCHOR_CONTEXT = [32, 128, 512, 2048];
const LOCATE_CONTEXT = [Number.POSITIVE_INFINITY, 12, 4];
const MAX_HITS = 50;
const ONE_SIDE_CONTEXT = 16;
const MAX_EDIT_COST = 2000;
const MERGE_GAP_WORDS = 2;
const TOKEN = /\s+|[\p{L}\p{N}_'’]+|[^\s\p{L}\p{N}_]/gu;
const WORD = /^[\p{L}\p{N}_'’]+$/u;
const MARKDOWN_SYNTAX = /[*_~`[\]()<>|\\#\n]/;

function hits(content: string, needle: string): number[] {
  const found: number[] = [];

  for (
    let index = content.indexOf(needle);
    index !== -1 && found.length < MAX_HITS;
    index = content.indexOf(needle, index + 1)
  ) {
    found.push(index);
  }

  return found;
}

function places(
  content: string,
  { head, quote, tail }: { head: string; quote: string; tail: string },
  { atStart, atEnd }: { atStart: boolean; atEnd: boolean },
): number[] {
  const needle = head + quote + tail;

  if (atStart && atEnd) return content === needle ? [head.length] : [];

  if (atStart) return content.startsWith(needle) ? [head.length] : [];

  if (atEnd) return content.endsWith(needle) ? [content.length - tail.length - quote.length] : [];

  return needle ? hits(content, needle).map((index) => index + head.length) : [];
}

/**
 * Finds a suggestion's text: its quote with the stored context on both sides, then with less of
 * it when the text nearby changed. An empty side means the start or end of the content. When both
 * sides changed, one side alone still finds it if that side is the start or end of the content, or
 * all of its stored context (at least 16 characters) is still there. It lands only where it
 * matches exactly once; a match in more than one place, or none, orphans it rather than move it to
 * another occurrence.
 */
export function locateSuggestion(
  content: string,
  { quote, before, after, orphaned }: ArtifactSuggestionAnchor,
): SuggestionPlace {
  if (orphaned) return { orphaned: 'The original text changed or can no longer be identified.' };

  const atStart = before === '';
  const atEnd = after === '';
  const tries = LOCATE_CONTEXT.map((size) => ({
    head: size >= before.length ? before : before.slice(before.length - size),
    tail: after.slice(0, size),
    atStart,
    atEnd,
  }));

  if (quote && (atStart || before.length >= ONE_SIDE_CONTEXT)) {
    tries.push({ head: before, tail: '', atStart, atEnd: false });
  }

  if (quote && (atEnd || after.length >= ONE_SIDE_CONTEXT)) {
    tries.push({ head: '', tail: after, atStart: false, atEnd });
  }

  for (const { head, tail, ...edges } of tries) {
    const found = places(content, { head, quote, tail }, edges);

    if (found.length === 1) return { start: found[0], end: found[0] + quote.length };

    if (found.length > 1) return { orphaned: 'This text now appears in more than one place.' };
  }

  return { orphaned: "Can't find this text." };
}

/**
 * The anchor for a span of `content`: the span's text and enough text on each side to find that
 * one place again. Throws when even 2,048 characters of context match more than one place.
 */
export function anchorAt(content: string, { start, end }: TextRange): ArtifactSuggestionAnchor {
  const quote = content.slice(start, end);

  for (const size of ANCHOR_CONTEXT) {
    const anchor = {
      quote,
      before: content.slice(Math.max(0, start - size), start),
      after: content.slice(end, end + size),
    };

    const place = locateSuggestion(content, anchor);

    if (!('orphaned' in place) && place.start === start) return anchor;
  }

  throw new Error('This text repeats too often to tell its place. Change a larger part of it.');
}

/** The content with one suggestion applied, or the reason it can't be. */
export function applySuggestion(
  content: string,
  suggestion: Pick<ArtifactSuggestion, 'anchor' | 'change'>,
): { content: string; change: TextChange } | { orphaned: string } {
  const place = locateSuggestion(content, suggestion.anchor);

  if ('orphaned' in place) return place;

  return {
    content: content.slice(0, place.start) + suggestion.change + content.slice(place.end),
    change: { ...place, change: suggestion.change },
  };
}

type Hunk = { a: TextRange; b: TextRange };

function matchingPairs(a: readonly string[], b: readonly string[]): [number, number][] | undefined {
  const n = a.length;
  const m = b.length;
  const offset = n + m + 1;
  const v = new Int32Array(2 * offset + 1);
  const trace: Int32Array[] = [];

  for (let d = 0; d <= Math.min(n + m, MAX_EDIT_COST); d++) {
    trace.push(v.slice(offset - d - 1, offset + d + 2));

    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])
          ? v[offset + k + 1]
          : v[offset + k - 1] + 1;

      let y = x - k;

      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }

      v[offset + k] = x;

      if (x >= n && y >= m) return backtrack(trace, n, m);
    }
  }

  return undefined;
}

function backtrack(trace: Int32Array[], n: number, m: number): [number, number][] {
  const pairs: [number, number][] = [];
  let x = n;
  let y = m;

  for (let d = trace.length - 1; d >= 0; d--) {
    const v = trace[d];
    const at = (k: number) => v[k + d + 1];
    const k = x - y;
    const previous = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const px = d === 0 ? 0 : at(previous);
    const py = d === 0 ? 0 : px - previous;

    while (x > px && y > py) {
      x--;
      y--;
      pairs.push([x, y]);
    }

    x = px;
    y = py;
  }

  return pairs.reverse();
}

function hunks(a: readonly string[], b: readonly string[]): Hunk[] {
  let head = 0;

  while (head < a.length && head < b.length && a[head] === b[head]) head++;

  let tail = 0;

  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  ) {
    tail++;
  }

  const middleA = a.slice(head, a.length - tail);
  const middleB = b.slice(head, b.length - tail);
  const pairs = matchingPairs(middleA, middleB) ?? [];
  const found: Hunk[] = [];
  let x = 0;
  let y = 0;

  for (const [px, py] of [...pairs, [middleA.length, middleB.length] as [number, number]]) {
    if (px > x || py > y) {
      found.push({
        a: { start: head + x, end: head + px },
        b: { start: head + y, end: head + py },
      });
    }

    x = px + 1;
    y = py + 1;
  }

  return found;
}

function offsets(parts: readonly string[]): number[] {
  const at = [0];

  for (const part of parts) at.push(at.at(-1)! + part.length);

  return at;
}

function wordChanges(old: string, next: string, base: number, exact: boolean): TextChange[] {
  if (!old || !next) return [{ start: base, end: base + old.length, change: next }];

  const a = old.match(TOKEN) ?? [];
  const b = next.match(TOKEN) ?? [];
  const at = offsets(a);
  const bt = offsets(b);
  const merged: Hunk[] = [];

  for (const hunk of hunks(a, b)) {
    const last = merged.at(-1);
    const gap = last ? a.slice(last.a.end, hunk.a.start) : [];
    const words = gap.filter((token) => WORD.test(token)).length;

    if (!exact && last && words <= MERGE_GAP_WORDS && !gap.join('').includes('\n')) {
      last.a.end = hunk.a.end;
      last.b.end = hunk.b.end;
    } else {
      merged.push({ a: { ...hunk.a }, b: { ...hunk.b } });
    }
  }

  const changes = merged.map(({ a: ra, b: rb }) => ({
    start: base + at[ra.start],
    end: base + at[ra.end],
    change: next.slice(bt[rb.start], bt[rb.end]),
  }));

  const crossesSyntax = changes.some(
    ({ start, end, change }) =>
      MARKDOWN_SYNTAX.test(old.slice(start - base, end - base)) || MARKDOWN_SYNTAX.test(change),
  );

  return crossesSyntax && !exact
    ? [{ start: base, end: base + old.length, change: next }]
    : changes;
}

/**
 * The changes that turn `old` into `next`: changed lines first, then the changed words within
 * them, with edits a word or two apart joined into one. A change that touches markdown syntax,
 * such as `**` or a link's brackets, covers its whole changed lines, so accepting it never splits
 * a delimiter. `exact` skips the joining and widening, for checking what a write really touches.
 */
export function diffText(
  old: string,
  next: string,
  { exact = false }: { exact?: boolean } = {},
): TextChange[] {
  if (old === next) return [];

  const a = old.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const b = next.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const at = offsets(a);
  const bt = offsets(b);

  return hunks(a, b).flatMap(({ a: ra, b: rb }) =>
    wordChanges(
      old.slice(at[ra.start], at[ra.end]),
      next.slice(bt[rb.start], bt[rb.end]),
      at[ra.start],
      exact,
    ),
  );
}

function overlaps(change: TextRange, place: TextRange): boolean {
  if (place.start === place.end) {
    return change.start === change.end
      ? change.start === place.start
      : change.start < place.start && place.start < change.end;
  }

  if (change.start === change.end) return place.start < change.start && change.start < place.end;

  return change.start < place.end && place.start < change.end;
}

function orphan(suggestion: ArtifactSuggestion): ArtifactSuggestion {
  return { ...suggestion, anchor: { ...suggestion.anchor, orphaned: true } };
}

function ambiguousBoundary(old: string, edit: TextChange, place: TextRange): boolean {
  if (place.start === place.end || (edit.start !== edit.end && edit.change)) return false;

  const quote = old.slice(place.start, place.end);
  const text = edit.change || old.slice(edit.start, edit.end);

  return (
    (edit.start === place.end && text.endsWith(quote)) ||
    (edit.end === place.start && text.startsWith(quote))
  );
}

/**
 * Move each anchor by the length of the edits before it. Use the actual ranges for a targeted
 * edit or review. With only two snapshots, a diff can leave two equally valid targets. Keep
 * such suggestions for rejection, without letting a later lookup silently choose a different word.
 */
export function followSuggestions(
  old: string,
  next: string,
  suggestions: readonly ArtifactSuggestion[],
  edits?: readonly TextChange[],
): ArtifactSuggestion[] {
  if (old === next || suggestions.length === 0) return [...suggestions];

  const changes = edits ?? diffText(old, next, { exact: true });

  return suggestions.map((suggestion) => {
    const place = locateSuggestion(old, suggestion.anchor);

    if ('orphaned' in place) return orphan(suggestion);

    if (
      changes.some(
        (change) => overlaps(change, place) || (!edits && ambiguousBoundary(old, change, place)),
      )
    ) {
      return orphan(suggestion);
    }

    const shift = changes
      .filter((change) => change.end <= place.start)
      .reduce((sum, change) => sum + change.change.length - (change.end - change.start), 0);

    try {
      const anchor = anchorAt(next, { start: place.start + shift, end: place.end + shift });

      return anchor.quote === suggestion.anchor.quote
        ? { ...suggestion, anchor }
        : orphan(suggestion);
    } catch {
      return orphan(suggestion);
    }
  });
}

/**
 * The first open suggestion whose text one of `changes` would touch. Text under an open
 * suggestion stays as it is until a person accepts or rejects it. An orphaned suggestion has no
 * text to protect.
 */
export function touchedSuggestion(
  content: string,
  changes: readonly TextRange[],
  suggestions: readonly ArtifactSuggestion[],
): ArtifactSuggestion | undefined {
  return suggestions.find((suggestion) => {
    const place = locateSuggestion(content, suggestion.anchor);

    return !('orphaned' in place) && changes.some((change) => overlaps(change, place));
  });
}

/** Throws, naming the suggestion, when one of `changes` touches text under an open suggestion. */
export function assertUntouched(
  content: string,
  changes: readonly TextRange[],
  suggestions: readonly ArtifactSuggestion[],
): void {
  const touched = touchedSuggestion(content, changes, suggestions);

  if (touched) {
    throw new Error(
      `That changes text under an open suggestion (${touched.id}: ${describeSuggestion(touched)}). Leave it until the person accepts or rejects it, or change text around it.`,
    );
  }
}

/** A suggestion as the model reads it: what it changes, and why it no longer applies, if so. */
export function toModelSuggestion(content: unknown, suggestion: ArtifactSuggestion) {
  const place =
    typeof content === 'string' ? locateSuggestion(content, suggestion.anchor) : undefined;

  return {
    id: suggestion.id,
    author: suggestion.author,
    quote: suggestion.anchor.quote,
    change: suggestion.change,
    ...(place && 'orphaned' in place ? { orphaned: place.orphaned } : {}),
  };
}

/** Every place `find` occurs in `content`, left to right and not overlapping, as `split` counts them. */
export function matchRanges(content: string, find: string): TextRange[] {
  const ranges: TextRange[] = [];

  for (
    let index = content.indexOf(find);
    index !== -1;
    index = content.indexOf(find, index + find.length)
  ) {
    ranges.push({ start: index, end: index + find.length });
  }

  return ranges;
}

/** A short line naming a suggestion's change, as its card and errors show it. */
export function describeSuggestion({ anchor, change }: ArtifactSuggestion): string {
  const clip = (text: string) => (text.length > 40 ? `${text.slice(0, 40)}…` : text);

  if (!anchor.quote) return `Insert “${clip(change)}”`;

  return change ? `Replace “${clip(anchor.quote)}”` : `Delete “${clip(anchor.quote)}”`;
}

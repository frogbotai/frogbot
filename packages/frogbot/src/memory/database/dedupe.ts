import { createHash } from 'node:crypto';

/** Two memories whose word sets overlap at least this much are near duplicates. */
export const NEAR_DUPLICATE_SIMILARITY = 0.9;

const MAX_QUERY_WORDS = 32;

/** Lowercase, punctuation stripped, whitespace collapsed. */
export function normalizeMemoryText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function memoryWords(text: string): string[] {
  const normalized = normalizeMemoryText(text);

  return normalized ? [...new Set(normalized.split(' '))] : [];
}

export function memoryFingerprint(text: string): string {
  return createHash('sha256').update(normalizeMemoryText(text)).digest('hex');
}

const FUNCTION_WORDS =
  'a about above after again all also am an and any are as at be been before being below between both ' +
  'but by can could did do does doing done down during each else ever few for from further get gets ' +
  'got had has have having he her here hers herself him himself his how i if in into is it its itself ' +
  'just let me might more most must my myself no nor not now of off on once only or other our ours ' +
  'ourselves out over own please re same shall she should so some such than that the their theirs them ' +
  'themselves then there these they this those through to too under until up us very was we were what ' +
  'when where which while who whom whose why will with would yes yet you your yours yourself yourselves';

const FILLER =
  'hi hello hey ok okay thanks thank thx ty cool great nice sure yeah yep nope fine good alright';

const FUNCTION_STOPWORDS: ReadonlySet<string> = new Set(FUNCTION_WORDS.split(' '));

const MEMORY_STOPWORDS: ReadonlySet<string> = new Set([
  ...FUNCTION_STOPWORDS,
  ...FILLER.split(' '),
]);

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

function acronyms(text: string): Set<string> {
  if (!/\p{Ll}/u.test(text) && memoryWords(text).length > 1) return new Set();

  return new Set(
    (text.match(/\b[A-Z]{2,}\b/g) ?? [])
      .map((word) => word.toLowerCase())
      .filter((word) => FUNCTION_STOPWORDS.has(word)),
  );
}

/**
 * The words of a query worth searching for: no stopwords, unless written as an acronym, and no
 * 1-letter words, except a CJK character. Empty means there is nothing to search for.
 */
export function memoryQueryWords(text: string): string[] {
  const kept = acronyms(text);

  return memoryWords(text).filter(
    (word) =>
      (word.length > 1 || CJK.test(word)) && (kept.has(word) || !MEMORY_STOPWORDS.has(word)),
  );
}

/** A lexical query that matches any of the words, so a near duplicate or a loose question still finds a memory. */
export function anyWordQuery(text: string): string | undefined {
  const words = memoryQueryWords(text).slice(0, MAX_QUERY_WORDS);

  return words.length ? words.join(' or ') : undefined;
}

/** Word-set Jaccard similarity, from 0 to 1. */
export function memorySimilarity(a: string, b: string): number {
  const left = new Set(memoryWords(a));
  const right = new Set(memoryWords(b));

  if (!left.size || !right.size) return 0;

  let shared = 0;

  for (const word of left) if (right.has(word)) shared++;

  return shared / (left.size + right.size - shared);
}

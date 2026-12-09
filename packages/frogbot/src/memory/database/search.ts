import type { Where } from 'payload';

import type { SearchHit, SearchMode } from '../../search/types.js';
import type { MemorySearchHit, MemoryTarget } from '../types.js';
import { MEMORIES_SLUG, MEMORY_SEARCH_INDEX } from './collection.js';
import { anyWordQuery, memoryQueryWords } from './dedupe.js';
import { findMemories, memoryBucket, type MemoryDoc, toMemory, toMemoryDoc } from './store.js';

const FALLBACK_WORDS = 16;

/**
 * The cosine similarity a match by meaning alone needs. A lexical match needs only one word that
 * isn't a stopword, so the floor never hides a memory that shares a word with the query.
 */
export const MIN_MEMORY_SIMILARITY = 0.3;

function isRelevant({ components, score }: SearchHit, mode: SearchMode): boolean {
  if (mode === 'lexical') return true;

  if (mode === 'vector') return score >= MIN_MEMORY_SIMILARITY;

  return Boolean(components?.lexical) || (components?.vector?.score ?? 0) >= MIN_MEMORY_SIMILARITY;
}

/** Searches the memory index: lexical, and hybrid when a query vector is given. With `floor`, matches by meaning alone below `MIN_MEMORY_SIMILARITY` are dropped. */
export async function searchMemoryIndex({
  floor = false,
  limit,
  query,
  target,
  vector,
}: {
  floor?: boolean;
  limit: number;
  query: string;
  target: MemoryTarget;
  vector?: number[];
}): Promise<{ doc: MemoryDoc; score: number }[]> {
  const text = anyWordQuery(query);

  if (!text && !vector) return [];

  const { hits, mode } = await target.req.frogbot.search({
    collection: MEMORIES_SLUG,
    index: MEMORY_SEARCH_INDEX,
    query: { ...(text ? { text } : {}), ...(vector ? { vector } : {}) },
    where: { bucket: { equals: memoryBucket(target) } },
    limit,
    depth: 0,
    overrideAccess: true,
    req: target.req,
  });

  return hits
    .filter((hit) => !floor || isRelevant(hit, mode))
    .map(({ doc, score }) => ({ doc: toMemoryDoc(doc), score }));
}

/** Plain MongoDB: a case-insensitive substring match on text and key, ranked by the share of query words matched. Stopwords don't count, so a match shares at least one real word. */
export async function searchMemoryFallback({
  candidates,
  limit,
  query,
  target,
}: {
  candidates: number;
  limit: number;
  query: string;
  target: MemoryTarget;
}): Promise<MemorySearchHit[]> {
  const words = memoryQueryWords(query).slice(0, FALLBACK_WORDS);

  if (!words.length) return [];

  const { docs } = await findMemories({
    target,
    where: {
      or: words.flatMap((word): Where[] => [
        { text: { contains: word } },
        { key: { contains: word } },
      ]),
    },
    limit: candidates,
    sort: '-updatedAt',
  });

  return docs
    .map((doc) => {
      const haystack = `${doc.text} ${doc.key ?? ''}`.toLowerCase();
      const matched = words.filter((word) => haystack.includes(word)).length;

      return { memory: toMemory(doc), score: matched / words.length };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

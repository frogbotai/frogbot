import type {
  SearchComponentRanking,
  SearchIndexDescriptor,
  SearchMode,
  SearchRanking,
} from './types.js';

/** The `ranking` a search adapter returns: one engine's, or both joined by rank (`rrf`) for a hybrid search. */
export function buildSearchRanking({
  approximate,
  index,
  methods,
  mode,
}: {
  approximate: boolean;
  index: SearchIndexDescriptor;
  /** What each engine calls its scoring, such as `postgres-fts` and `pgvector-hnsw`. */
  methods: { lexical: string; vector: string };
  mode: SearchMode;
}): SearchRanking {
  const lexical: SearchComponentRanking = {
    method: methods.lexical,
    higherIsBetter: true,
    approximate: false,
  };

  const vector: SearchComponentRanking = {
    method: methods.vector,
    higherIsBetter: index.vector?.metric !== 'euclidean',
    approximate,
  };

  if (mode === 'lexical') return lexical;

  if (mode === 'vector') return vector;

  return { method: 'rrf', higherIsBetter: true, approximate, components: { lexical, vector } };
}

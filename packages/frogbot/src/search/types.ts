import type { PopulateType, SelectType, TypedLocale, Where } from 'payload';

import type { CollectionSlug, TypedCollection } from '../types/generated.js';
import type { FrogBotRequest } from '../types/request.js';

export type SearchMetric = 'cosine' | 'euclidean' | 'dotProduct';

export type SearchIndexConfig = {
  lexical?: {
    fields: string[];
    language?: string;
  };
  vector?: {
    field: string;
    metric?: SearchMetric;
    approximate?: boolean;
  };
  hybrid?: {
    fusion?: 'rrf';
    weights?: {
      lexical: number;
      vector: number;
    };
  };
  defaultCandidates?: number;
  filters?: { exclude: string[]; fields?: never } | { fields: string[]; exclude?: never };
};

export type SearchFieldPath = {
  path: string;
  localized: boolean;
};

export type SearchFilterField = SearchFieldPath & {
  type: 'boolean' | 'date' | 'id' | 'number' | 'string';
  many: boolean;
  /** A hidden field: only the collection's read access may filter on it. */
  hidden?: boolean;
};

export type SearchIndexDescriptor = {
  name: string;
  lexical?: {
    fields: SearchFieldPath[];
    language?: string;
  };
  vector?: SearchFieldPath & {
    dimensions: number;
    metric: SearchMetric;
    approximate: boolean;
  };
  hybrid?: {
    fusion: 'rrf';
    weights: { lexical: number; vector: number };
  };
  defaultCandidates?: number;
  filterFields: Record<string, SearchFilterField>;
};

export type SearchIndexDescriptors = Record<string, SearchIndexDescriptor>;

export type SearchCollection = {
  slug: string;
  search: SearchIndexDescriptors;
};

export type SearchMode = 'lexical' | 'vector' | 'hybrid';

export type SearchQuery = {
  text?: string;
  vector?: number[];
};

export type SearchComponentRanking = {
  method: string;
  higherIsBetter: boolean;
  approximate: boolean;
};

export type SearchRanking = SearchComponentRanking & {
  components?: {
    lexical: SearchComponentRanking;
    vector: SearchComponentRanking;
  };
};

export type SearchOptions<T extends CollectionSlug = CollectionSlug> = {
  collection: T;
  index: string;
  query: SearchQuery;
  where?: Where;
  limit?: number;
  candidates?: number;
  select?: SelectType;
  depth?: number;
  populate?: PopulateType;
  draft?: boolean;
  locale?: string;
  fallbackLocale?: false | TypedLocale;
  overrideAccess?: boolean;
  req?: FrogBotRequest;
};

export type SearchHitComponent = {
  rank: number;
  score: number;
};

export type SearchHitComponents = {
  lexical: SearchHitComponent | null;
  vector: SearchHitComponent | null;
};

export type SearchHit<T extends CollectionSlug = CollectionSlug> = {
  doc: TypedCollection<T>;
  score: number;
  components?: SearchHitComponents;
};

export type SearchResult<T extends CollectionSlug = CollectionSlug> = {
  mode: SearchMode;
  ranking: SearchRanking;
  hits: SearchHit<T>[];
};

export type SearchManyCollection<T extends CollectionSlug = CollectionSlug> = Pick<
  SearchOptions<T>,
  'collection' | 'index' | 'where' | 'select' | 'candidates' | 'depth' | 'populate'
>;

export type SearchManyOptions<C extends readonly CollectionSlug[] = readonly CollectionSlug[]> =
  Pick<
    SearchOptions,
    'query' | 'limit' | 'draft' | 'locale' | 'fallbackLocale' | 'overrideAccess' | 'req'
  > & {
    collections: { [K in keyof C]: SearchManyCollection<C[K]> };
  };

export type SearchManyCollectionResult<T extends CollectionSlug = CollectionSlug> = {
  collection: T;
} & SearchResult<T>;

export type SearchManyResult<C extends readonly CollectionSlug[] = readonly CollectionSlug[]> = {
  results: { [K in keyof C]: SearchManyCollectionResult<C[K]> };
};

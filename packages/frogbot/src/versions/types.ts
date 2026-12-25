import type { CommonArgs, DocID, TrashArgs } from '../collections/config/types.js';
import type { CollectionSlug } from '../types/generated.js';
import type { Sort, Where } from '../types/payload.js';

export type TypeWithVersion<T> = {
  createdAt: string;
  id: string;
  latest?: boolean;
  parent: number | string;
  publishedLocale?: string;
  snapshot?: boolean;
  updatedAt: string;
  version: T;
};

export type FindVersionsArgs<TSlug extends CollectionSlug> = CommonArgs &
  TrashArgs & {
    collection: TSlug;
    where?: Where;
    sort?: Sort;
    limit?: number;
    page?: number;
    pagination?: boolean;
  };

export type FindVersionByIDArgs<TSlug extends CollectionSlug> = CommonArgs &
  TrashArgs & {
    collection: TSlug;
    id: DocID;
  };

export type CountVersionsArgs<TSlug extends CollectionSlug> = CommonArgs & {
  collection: TSlug;
  where?: Where;
};

export type RestoreVersionArgs<TSlug extends CollectionSlug> = Omit<CommonArgs, 'select'> & {
  collection: TSlug;
  id: DocID;
  select?: never;
};

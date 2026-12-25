import type { PostgresAdapter } from '@frogbotai/db-postgres';
import { integer as pgInteger, pgTable } from '@frogbotai/db-postgres/drizzle/pg-core';
import type { SQLiteAdapter } from '@frogbotai/db-sqlite';
import { integer, sqliteTable } from '@frogbotai/db-sqlite/drizzle/sqlite-core';
import { expectTypeOf } from 'vitest';

export const pgPosts = pgTable('posts', { id: pgInteger('id') });
export const posts = sqliteTable('posts', { id: integer('id') });

declare module '@frogbotai/db-postgres' {
  export interface GeneratedDatabaseSchema {
    schema: { posts: typeof pgPosts };
  }
}

declare module '@frogbotai/db-sqlite' {
  export interface GeneratedDatabaseSchema {
    schema: { posts: typeof posts };
  }
}

expectTypeOf<keyof PostgresAdapter['drizzle']['query']>().toEqualTypeOf<'posts'>();
expectTypeOf<keyof SQLiteAdapter['drizzle']['query']>().toEqualTypeOf<'posts'>();

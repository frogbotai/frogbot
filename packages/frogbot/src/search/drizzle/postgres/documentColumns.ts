import { createHash } from 'node:crypto';

import type { DrizzleAdapter } from '@payloadcms/drizzle';
import { sql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';

import { searchColumnPrefix } from '../../../database/searchColumn.js';
import { buildTSVector } from './buildTSVector.js';

/** A stored `tsvector` column with its GIN index, for lexical fields that share one table. */
export type DocumentColumn = {
  column: string;
  expression: string;
  index: string;
  sources: string[];
  table: string;
};

const documentColumns = new WeakMap<DrizzleAdapter, DocumentColumn[]>();

export function setDocumentColumns(adapter: DrizzleAdapter, columns: DocumentColumn[]): void {
  documentColumns.set(adapter, columns);
}

export function getDocumentColumns(adapter: DrizzleAdapter): DocumentColumn[] {
  return documentColumns.get(adapter) ?? [];
}

export function getDocumentExpression({
  language,
  sources,
}: {
  language: string | undefined;
  sources: string[];
}): string {
  const columns = sources.map((source) => sql.identifier(source));

  return new PgDialect().sqlToQuery(buildTSVector({ columns, language })).sql;
}

/** Names a column after what it holds, so a changed search config gets a new column instead of a stale one. */
export function getDocumentColumnName(expression: string): string {
  return `${searchColumnPrefix}${createHash('sha256').update(expression).digest('hex').slice(0, 12)}`;
}

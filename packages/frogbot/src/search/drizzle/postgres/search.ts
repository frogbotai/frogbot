import type { GenericColumn } from '@payloadcms/drizzle';
import {
  and,
  asc,
  cosineDistance,
  getTableName,
  inArray,
  innerProduct,
  isNotNull,
  l2Distance,
  type SQL,
  sql,
} from 'drizzle-orm';
import { type PgTable, QueryBuilder } from 'drizzle-orm/pg-core';
import type { PayloadRequest } from 'payload';

import { assertPostgresAdapter, type PostgresAdapter } from '../../../database/guards.js';
import type { AdapterSearch } from '../../../database/types.js';
import { searchNotReady } from '../../errors.js';
import { buildSearchRanking } from '../../ranking.js';
import type { SearchIndexDescriptor } from '../../types.js';
import { buildSearchQuery, type SearchQueryParts } from '../buildSearchQuery.js';
import { type SearchRow, toSearchRows } from '../toSearchRows.js';
import { maxHNSWDimensions } from './buildSchema.js';
import { buildTSVector, getTextSearchConfig } from './buildTSVector.js';
import {
  type DocumentColumn,
  getDocumentColumns,
  getDocumentExpression,
} from './documentColumns.js';
import { getErrorCode } from './getErrorCode.js';

const defaultEFSearch = 40;

const maxEFSearch = 1000;

const rankConstant = 60;

const readinessCodes = new Set(['42703', '42704', '42883', '42P01']);

function select(
  { filter, joins, rowID, table }: SearchQueryParts,
  selection: Record<string, SQL.Aliased>,
  where: SQL | undefined,
) {
  let query = new QueryBuilder()
    .select(selection)
    .from(table as PgTable)
    .$dynamic();

  for (const join of joins) {
    query = query[join.type ?? 'leftJoin'](join.table as PgTable, join.condition);
  }

  if (!filter.joins.length) return query.where(and(filter.where, where));

  let eligible = new QueryBuilder()
    .select({ id: sql`${rowID}`.as('id') })
    .from(table as PgTable)
    .$dynamic();

  for (const join of filter.joins) {
    eligible = eligible[join.type ?? 'leftJoin'](join.table as PgTable, join.condition);
  }

  return query.where(and(inArray(rowID, eligible.where(filter.where)), where));
}

type Database = Pick<PostgresAdapter['drizzle'], 'execute'>;

const readyColumns = new WeakMap<PostgresAdapter, Set<DocumentColumn>>();

async function isReady({
  adapter,
  database,
  document,
}: {
  adapter: PostgresAdapter;
  database: Database;
  document: DocumentColumn;
}): Promise<boolean> {
  const ready = readyColumns.get(adapter) ?? new Set();

  if (ready.has(document)) return true;

  const table = [adapter.schemaName, document.table]
    .flatMap((name) => (name ? [`"${name.replaceAll('"', '""')}"`] : []))
    .join('.');

  const { rows } = await database.execute(
    sql`select 1 from pg_attribute where attrelid = to_regclass(${table}) and attname = ${document.column} and not attisdropped`,
  );

  if (!rows.length) return false;

  readyColumns.set(adapter, ready.add(document));

  return true;
}

async function getDocument({
  adapter,
  columns,
  database,
  language,
}: {
  adapter: PostgresAdapter;
  columns: GenericColumn[];
  database: Database;
  language: string | undefined;
}): Promise<SQL> {
  const [{ table }] = columns;
  const expression = getDocumentExpression({ language, sources: columns.map(({ name }) => name) });

  const stored = columns.every((column) => column.table === table)
    ? getDocumentColumns(adapter).find(
        (document) => document.table === getTableName(table) && document.expression === expression,
      )
    : undefined;

  return stored && (await isReady({ adapter, database, document: stored }))
    ? sql`${table}.${sql.identifier(stored.column)}`
    : buildTSVector({ columns, language });
}

function lexicalQuery({
  document,
  language,
  parts,
  text,
}: {
  document: SQL;
  language: string | undefined;
  parts: SearchQueryParts;
  text: string;
}) {
  const query = sql`websearch_to_tsquery(${getTextSearchConfig(language)}, ${text})`;
  const score = sql<number>`ts_rank_cd(${document}, ${query})`;

  return select(
    parts,
    { id: sql`${parts.id}`.as('id'), score: score.as('score') },
    sql`${document} @@ ${query}`,
  ).orderBy(sql`"score" desc`, asc(parts.id));
}

function vectorQuery(parts: SearchQueryParts, index: SearchIndexDescriptor, vector: number[]) {
  const column = parts.columns.at(-1) as GenericColumn;

  const distance = {
    cosine: cosineDistance,
    dotProduct: innerProduct,
    euclidean: l2Distance,
  }[index.vector!.metric](column, vector);

  const score = {
    cosine: sql<number>`1 - (${distance})`,
    dotProduct: sql<number>`(${distance}) * -1`,
    euclidean: distance,
  }[index.vector!.metric];

  return select(
    parts,
    { id: sql`${parts.id}`.as('id'), distance: distance.as('distance'), score: score.as('score') },
    and(isNotNull(column), sql`(${distance}) <> 'NaN'`),
  ).orderBy(distance);
}

async function getDatabase(adapter: PostgresAdapter, req: PayloadRequest) {
  const transactionID = await req.transactionID;

  return (transactionID && adapter.sessions[transactionID]?.db) || adapter.drizzle;
}

export const search: AdapterSearch = async ({
  candidates,
  collection,
  db,
  draft,
  index,
  limit,
  locale,
  mode,
  query,
  req,
  where,
}) => {
  const adapter = assertPostgresAdapter(db, 'Search');

  const approximate =
    mode !== 'lexical' &&
    index.vector!.approximate &&
    index.vector!.dimensions <= maxHNSWDimensions;

  const ranking = buildSearchRanking({
    approximate,
    index,
    methods: { lexical: 'postgres-fts', vector: approximate ? 'pgvector-hnsw' : 'pgvector-exact' },
    mode,
  });

  const paths = [
    ...(mode !== 'vector' ? index.lexical!.fields.map(({ path }) => path) : []),
    ...(mode !== 'lexical' ? [index.vector!.path] : []),
  ];

  const depth = Math.max(limit, candidates ?? limit);

  try {
    const parts = buildSearchQuery({
      adapter,
      collection,
      draft,
      locale,
      paths,
      where,
    });

    const database = await getDatabase(adapter, req);

    const lexicalCandidates = async (size: number) => {
      const { fields, language } = index.lexical!;
      const columns = parts.columns.slice(0, fields.length);
      const document = await getDocument({ adapter, columns, database, language });

      return lexicalQuery({ document, language, parts, text: query.text! }).limit(size).getSQL();
    };

    let statement: SQL;

    if (mode === 'lexical') {
      statement = await lexicalCandidates(limit);
    } else if (mode === 'vector') {
      statement = vectorQuery(parts, index, query.vector!).limit(limit).getSQL();
    } else {
      const { lexical, vector } = index.hybrid!.weights;
      const vectorCandidates = vectorQuery(parts, index, query.vector!).limit(depth);

      statement = sql`
        with lexical as (
          select id, score, row_number() over (order by score desc, id)::integer as rank
          from (${await lexicalCandidates(depth)}) as candidates
        ),
        vector as (
          select id, score, row_number() over (order by distance, id)::integer as rank
          from ${vectorCandidates} as candidates
        )
        select
          coalesce(lexical.id, vector.id) as id,
          coalesce(${lexical}::double precision / (${rankConstant} + lexical.rank), 0) +
            coalesce(${vector}::double precision / (${rankConstant} + vector.rank), 0) as score,
          lexical.rank as lexical_rank,
          lexical.score as lexical_score,
          vector.rank as vector_rank,
          vector.score as vector_score
        from lexical
        full outer join vector on lexical.id = vector.id
        order by score desc, id
        limit ${limit}
      `;
    }

    const efSearch = Math.min(maxEFSearch, Math.max(defaultEFSearch, depth));

    const settings = approximate
      ? [
          sql`set local hnsw.iterative_scan = strict_order`,
          sql`set local hnsw.ef_search = ${sql.raw(String(efSearch))}`,
        ]
      : mode !== 'lexical' && index.vector!.dimensions <= maxHNSWDimensions
        ? [sql`set local enable_indexscan = off`]
        : [];

    const { rows } = settings.length
      ? await database.transaction(async (tx) => {
          for (const setting of settings) await tx.execute(setting);

          return tx.execute<SearchRow>(statement);
        })
      : await database.execute<SearchRow>(statement);

    return { ranking, rows: toSearchRows(rows, mode) };
  } catch (error) {
    readyColumns.delete(adapter);

    if (readinessCodes.has(getErrorCode(error) ?? '')) {
      throw searchNotReady(
        `Search index '${index.name}' in collection '${collection}' is not ready. Run migrations to create its columns and indexes.`,
      );
    }

    throw error;
  }
};

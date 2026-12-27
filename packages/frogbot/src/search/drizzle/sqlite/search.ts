import { type SQL, sql } from 'drizzle-orm';
import type { PayloadRequest } from 'payload';

import type { AdapterSearch } from '../../../database/types.js';
import { buildSearchRanking } from '../../ranking.js';
import { buildSearchQuery } from '../buildSearchQuery.js';
import { type SearchRow, toSearchRows } from '../toSearchRows.js';
import { assertSQLiteSearchAdapter, getSearchDatabase } from './guards.js';
import { buildHybridQuery } from './queries/buildHybridQuery.js';
import { buildLexicalQuery } from './queries/buildLexicalQuery.js';
import { buildMatchQuery } from './queries/buildMatchQuery.js';
import { buildSearchFilter } from './queries/buildSearchFilter.js';
import { buildVectorQuery } from './queries/buildVectorQuery.js';
import { getSearchTarget } from './schema/getSearchTarget.js';
import type { SearchDatabase, SQLiteSearchAdapter } from './types.js';

async function getDatabase(
  adapter: SQLiteSearchAdapter,
  req: PayloadRequest,
): Promise<SearchDatabase> {
  const transactionID = await req.transactionID;

  return getSearchDatabase(
    (transactionID && adapter.sessions[transactionID]?.db) || adapter.drizzle,
  );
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
  const adapter = assertSQLiteSearchAdapter(db);
  const { localization } = adapter.payload.config;
  const versions =
    draft && Boolean(adapter.payload.collections[collection].config.versions?.drafts);

  const target = getSearchTarget({ adapter, collection, index, versions });
  const approximate = mode !== 'lexical' && Boolean(target.vector?.index);

  const parts = buildSearchQuery({
    adapter,
    collection,
    draft,
    locale,
    paths: mode !== 'lexical' && !approximate ? [index.vector!.path] : [],
    where,
  });

  const filter = buildSearchFilter(parts);
  const requestedLocale = locale ?? (localization ? localization.defaultLocale : '');
  const depth = Math.max(limit, candidates ?? limit);
  const match = query.text === undefined ? undefined : buildMatchQuery(query.text);

  const ranking = buildSearchRanking({
    approximate,
    index,
    methods: { lexical: 'sqlite-fts5', vector: approximate ? 'libsql-diskann' : 'libsql-exact' },
    mode,
  });

  const lexical = (size: number): SQL =>
    match
      ? buildLexicalQuery({ filter, limit: size, locale: requestedLocale, match, target })
      : sql`SELECT NULL AS "id", NULL AS "score" WHERE 0`;

  const vector = (size: number): SQL =>
    buildVectorQuery({
      depth,
      filter,
      limit: size,
      locale: requestedLocale,
      parts,
      target,
      vector: query.vector!,
    });

  if (mode === 'lexical' && !match) return { ranking, rows: [] };

  const statement = {
    lexical: () => lexical(limit),
    vector: () => vector(limit),
    hybrid: () =>
      buildHybridQuery({
        lexical: lexical(depth),
        limit,
        vector: vector(depth),
        weights: index.hybrid!.weights,
      }),
  }[mode]();

  const database = await getDatabase(adapter, req);
  const rows = await database.all<SearchRow>(statement);

  return { ranking, rows: toSearchRows(rows, mode) };
};

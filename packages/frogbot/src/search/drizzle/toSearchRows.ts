import type { AdapterSearchRow } from '../../database/types.js';
import type { SearchHitComponent, SearchMode } from '../types.js';

/** A row of a ranked SQL query; only a hybrid one has the ranks and scores of both engines. */
export type SearchRow = {
  id: number | string;
  score: number | string;
  lexical_rank?: number | null;
  lexical_score?: number | null;
  vector_rank?: number | null;
  vector_score?: number | null;
};

function getComponent(
  rank: number | null | undefined,
  score: number | null | undefined,
): SearchHitComponent | null {
  return rank == null || score == null ? null : { rank: Number(rank), score: Number(score) };
}

export function toSearchRows(rows: SearchRow[], mode: SearchMode): AdapterSearchRow[] {
  return rows.map((row) => ({
    id: row.id,
    score: Number(row.score),
    ...(mode === 'hybrid' && {
      components: {
        lexical: getComponent(row.lexical_rank, row.lexical_score),
        vector: getComponent(row.vector_rank, row.vector_score),
      },
    }),
  }));
}

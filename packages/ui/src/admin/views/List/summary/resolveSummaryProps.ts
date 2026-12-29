import { LIST_DEFAULT_LIMIT } from 'frogbot';
import { getSummaryKind, SUMMARY_OPERATIONS } from 'frogbot/internal';
import type { PayloadRequest, SanitizedCollectionConfig, Where } from 'payload';
import { combineWhereConstraints, mergeListSearchAndWhere } from 'payload/shared';

import type { ListFrameSummary } from '../ListFrame.client.js';
import { readSummaryChoices, type SummaryColumn } from './summary.js';

/** The footer totals' setup: what each column can total, the choices, and the filter they count by. */
export async function resolveSummaryProps({
  collectionConfig,
  columns,
  defaults,
  preference,
  preferenceKey,
  query,
  req,
}: {
  collectionConfig: SanitizedCollectionConfig;
  columns: string[];
  defaults: ListFrameSummary['defaults'];
  preference: unknown;
  preferenceKey: string;
  query: Record<string, unknown>;
  req: PayloadRequest;
}): Promise<ListFrameSummary> {
  const summaryColumns: Record<string, SummaryColumn> = {};

  for (const path of columns) {
    const kind = getSummaryKind({ collection: collectionConfig, path, payload: req.payload });

    if (kind) summaryColumns[path] = { kind, operations: SUMMARY_OPERATIONS[kind] };
  }

  const baseFilter = await collectionConfig.admin.baseFilter?.({
    limit:
      Number(query.limit) ||
      (collectionConfig.admin.pagination?.defaultLimit ?? LIST_DEFAULT_LIMIT),
    page: Number(query.page) || 1,
    req,
    sort: typeof query.sort === 'string' ? query.sort : '',
  });

  const where = mergeListSearchAndWhere({
    collectionConfig,
    search: typeof query.search === 'string' ? query.search : '',
    where: combineWhereConstraints([query.where as Where | undefined, baseFilter ?? undefined]),
  });

  return {
    columns: summaryColumns,
    defaults,
    preferenceKey,
    saved: readSummaryChoices(preference),
    where,
  };
}

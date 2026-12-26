import { getSummaryKind, SUMMARY_OPERATIONS } from 'frogbot/internal';
import type { PayloadRequest, SanitizedCollectionConfig, Where } from 'payload';
import { combineWhereConstraints, mergeListSearchAndWhere } from 'payload/shared';

import type { ListFrameSummary } from '../ListFrame.client.js';
import { readSummaryChoices, type SummaryColumn } from './summary.js';

/** The footer totals' setup: what each column can total, the choices, and the filter they count by. */
export function resolveSummaryProps({
  baseFilter,
  collectionConfig,
  columns,
  defaults,
  preference,
  preferenceKey,
  query,
  req,
  where,
}: {
  baseFilter: undefined | Where;
  collectionConfig: SanitizedCollectionConfig;
  columns: string[];
  defaults: ListFrameSummary['defaults'];
  preference: unknown;
  preferenceKey: string;
  query: Record<string, unknown>;
  req: PayloadRequest;
  where: undefined | Where;
}): ListFrameSummary {
  const summaryColumns: Record<string, SummaryColumn> = {};

  for (const path of columns) {
    const kind = getSummaryKind({ collection: collectionConfig, path, payload: req.payload });

    if (kind) summaryColumns[path] = { kind, operations: SUMMARY_OPERATIONS[kind] };
  }

  return {
    columns: summaryColumns,
    defaults,
    preferenceKey,
    saved: readSummaryChoices(preference),
    where: mergeListSearchAndWhere({
      collectionConfig,
      search: typeof query.search === 'string' ? query.search : '',
      where: combineWhereConstraints([where, baseFilter]),
    }),
  };
}

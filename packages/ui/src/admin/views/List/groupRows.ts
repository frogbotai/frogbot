import type { ColumnPreference, PaginatedDocs, ViewTypes, Where } from 'payload';
import type { ReactNode } from 'react';

import type { RowProps } from './rowProps.js';

/** The FrogBot server function that renders the rows of groups the page shows without them. */
export const RENDER_LIST_GROUPS = 'frogbot-render-list-groups';

/** One group of a grouped list, as its rows are asked for. */
export type ListGroup = { key: string; label: string; value: unknown };

/** The query and columns the groups of a list share. */
export type ListGroupsQuery = {
  collectionSlug: string;
  columns: ColumnPreference[];
  enableRowSelections: boolean;
  groupBy: string;
  /** Rows per group. */
  limit: number;
  /** Tells the rows of one locale from another's; the server reads its own from the request. */
  locale?: string;
  sort?: string;
  viewType?: ViewTypes;
  where: Where;
};

export type RenderListGroupsArgs = ListGroupsQuery & { groups: ListGroup[] };

/** One group's page of rows, rendered on the server. */
export type GroupRows = { data: PaginatedDocs; rowProps: RowProps; Table: ReactNode };

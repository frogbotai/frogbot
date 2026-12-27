import { LIST_DEFAULT_LIMIT } from 'frogbot';
import type {
  ClientCollectionConfig,
  ColumnPreference,
  PaginatedDocs,
  PayloadRequest,
  SanitizedCollectionConfig,
  SanitizedFieldsPermissions,
  ViewTypes,
  Where,
} from 'payload';
import { combineWhereConstraints, mergeListSearchAndWhere } from 'payload/shared';
import type { ReactNode } from 'react';

import { getPath, setPath, toCellData } from '../cells.js';
import type { DeleteAccess } from '../deleteAccess.js';
import { canCreateField } from '../fieldPermissions.js';
import { buildGroupWhere, getGroupKey } from '../groups/keys.js';
import {
  getGroupLimit,
  type LaidOutGroup,
  layoutGroups,
  pickFirstGroups,
} from '../groups/layout.js';
import {
  hasFixedGroups,
  resolveGroupField,
  resolveGroups,
  resolveStrayGroups,
  selectPath,
} from '../groups/resolve.js';
import { parseRecordParam } from '../panel/panelNavigation.js';
import type { ListGroupsQuery } from './groupRows.js';
import { GroupSection } from './GroupSection.client.js';
import { findListRows, type GroupTableProps, renderGroupTable } from './groupTable.js';
import type { InlineAddSetup } from './inlineAddFields.js';

type Row = Record<string, unknown>;

function toPrefill(path: string, value: unknown, hasMany: boolean): Record<string, unknown> {
  if (value === null || value === undefined) return setPath(path, hasMany ? [] : null);

  return setPath(path, hasMany ? [value] : value);
}

const toPlain = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

async function findRecordGroups({
  collectionSlug,
  path,
  req,
}: {
  collectionSlug: string;
  path: string;
  req: PayloadRequest;
}): Promise<string[]> {
  const param: unknown = req.query?.record;
  const linked = parseRecordParam(
    typeof param === 'string' ? param : undefined,
    collectionSlug,
    (slug) => Object.hasOwn(req.payload.collections, slug),
  );

  if (linked?.collection !== collectionSlug) return [];

  const doc = await req.payload.findByID({
    id: linked.id,
    collection: collectionSlug,
    depth: 0,
    disableErrors: true,
    draft: true,
    overrideAccess: false,
    req,
    select: selectPath(path),
  });

  if (!doc) return [];

  const value = getPath(doc, path);

  return (Array.isArray(value) ? value : [value]).map((item) => getGroupKey(toCellData(item)));
}

async function findLastChange({
  collectionConfig,
  req,
  where,
}: {
  collectionConfig: SanitizedCollectionConfig;
  req: PayloadRequest;
  where: Where;
}): Promise<unknown> {
  if (!collectionConfig.timestamps) return undefined;

  const { docs } = await req.payload.find({
    collection: collectionConfig.slug,
    depth: 0,
    draft: true,
    limit: 1,
    overrideAccess: false,
    pagination: false,
    req,
    select: { updatedAt: true },
    sort: '-updatedAt',
    where,
  });

  return (docs as Row[])[0]?.updatedAt;
}

export type GroupedTable = {
  /** Each shown group's row count, keyed like the list's groups. */
  counts: Record<string, number>;
  docs: Row[];
  /** When any of the records last changed, when `docs` leave out some of the rows. */
  lastChange?: unknown;
  /** False when every group shows on one page, so the list's page controls stay hidden. */
  pagedGroups: boolean;
  /** What the rows of the groups left out of `docs` load with. */
  query: ListGroupsQuery;
  Table: ReactNode[];
  totalDocs: number;
};

/**
 * The list's grouped body, rendered on the server: groups in the field's option order, each in
 * Payload's table section with FrogBot's header. Rows and counts share one filter, over the
 * latest draft where the collection has drafts, so a count matches its rows. The first
 * groups bring one page of rows between them; the others show everything but their rows, which
 * load as they come near the screen. A collapsed group renders its header only.
 * Returns `undefined` for a field the list can't group by, so Payload's own grouping renders.
 */
export async function renderGroupedTable({
  access,
  baseFilter,
  canCreate,
  clientCollectionConfig,
  collapsed,
  collectionConfig,
  columns,
  enableRowSelections,
  fieldPermissions,
  groupBy,
  inlineAdd,
  limit,
  preferenceKey,
  query,
  req,
  sort,
  viewType,
}: {
  /** What the user may delete, for each group's selection. */
  access: DeleteAccess;
  baseFilter?: Where;
  canCreate: boolean;
  clientCollectionConfig: ClientCollectionConfig;
  collapsed: string[];
  collectionConfig: SanitizedCollectionConfig;
  columns: ColumnPreference[];
  enableRowSelections: boolean;
  fieldPermissions?: SanitizedFieldsPermissions;
  groupBy: string;
  /** Each group's add row from its create data; absent when the list adds no rows inline. */
  inlineAdd?: (group?: Record<string, unknown>) => InlineAddSetup;
  limit: number;
  /** The preference that keeps this view's collapsed groups. */
  preferenceKey: string;
  query: Record<string, unknown>;
  req: PayloadRequest;
  sort?: string;
  viewType?: ViewTypes;
}): Promise<GroupedTable | undefined> {
  const path = groupBy.replace(/^-/, '');
  const field = resolveGroupField(collectionConfig.fields, path);
  if (!field) return undefined;

  const collectionSlug = collectionConfig.slug;
  const where = mergeListSearchAndWhere({
    collectionConfig,
    search: typeof query.search === 'string' ? query.search : '',
    where: combineWhereConstraints([query.where as Where | undefined, baseFilter]),
  });

  const countRows = async (where: Where) =>
    (await findListRows({ collectionSlug, limit: 1, req, sort, where })).totalDocs;

  const fixed = hasFixedGroups(field);
  const draft = Boolean(collectionConfig.versions?.drafts);
  const [resolved, strays, noValueCount, totalDocs] = await Promise.all([
    resolveGroups({ collectionSlug, draft, field, path, req, where }),
    resolveStrayGroups({ collectionSlug, draft, field, path, req, where }),
    countRows(buildGroupWhere(where, path, null) as Where),
    countRows(where),
  ]);

  const layout = layoutGroups({
    descending: groupBy.startsWith('-'),
    fixed,
    groups: resolved,
    limit,
    noValueLabel: noValueCount > 0 ? req.i18n.t('general:noValue') : undefined,
    page: Number(query.page) || 1,
    strays,
  });

  const hasMany = 'hasMany' in field && field.hasMany === true;
  const canPrefill = canCreate && canCreateField(fieldPermissions, path.split('.'));

  const searching = typeof query.search === 'string' && query.search.trim() !== '';

  const isCollapsed = (key: string) => !searching && collapsed.includes(key);
  const groupWhere = (group: LaidOutGroup) => buildGroupWhere(where, path, group.value) as Where;
  const rowLimit = (key: string) => getGroupLimit(query.queryByGroup, key, limit);
  const firstRows = Math.max(limit, LIST_DEFAULT_LIMIT);
  const fits = limit <= 0 || totalDocs <= firstRows;

  const [counts, linked] = await Promise.all([
    Promise.all(
      layout.groups.map(async (group) =>
        fits && !isCollapsed(group.key) ? undefined : countRows(groupWhere(group)),
      ),
    ),
    fits ? new Array<string>() : findRecordGroups({ collectionSlug, path, req }),
  ]);

  const expanded = layout.groups.flatMap(({ key }, index) =>
    isCollapsed(key) || counts[index] === 0
      ? []
      : [
          {
            key,
            pinned: rowLimit(key) > limit || linked.includes(key),
            rows: Math.min(counts[index] ?? 0, rowLimit(key)),
          },
        ],
  );

  const first = pickFirstGroups(expanded, firstRows);
  const isPartial = expanded.some(({ key }) => !first.has(key));

  const counted = await Promise.all(
    layout.groups.map(async (group, index) => {
      const known = counts[index];
      const rows = first.has(group.key)
        ? await findListRows({
            collectionSlug,
            limit: rowLimit(group.key),
            pagination: known === undefined,
            req,
            sort,
            where: groupWhere(group),
          })
        : undefined;

      const count = known ?? rows?.totalDocs ?? 0;

      return {
        data: rows && count > 0 ? { ...rows, totalDocs: count } : undefined,
        group: { ...group, count },
        isCollapsed: isCollapsed(group.key),
      };
    }),
  );

  const table: Omit<GroupTableProps, 'group'> = {
    clientCollectionConfig,
    collectionConfig,
    columns,
    enableRowSelections,
    fieldPermissions,
    groupBy,
    req,
    viewType,
  };

  const Table = counted
    .filter(({ group }) => group.keepEmpty || group.count > 0)
    .map(({ data, group, isCollapsed: hidden }) => {
      const groupCanCreate = group.value === null ? canCreate : canPrefill;

      return renderGroup({
        access,
        canCreate: groupCanCreate,
        collapsed: hidden,
        data,
        group,
        hasMany,
        inlineAdd: groupCanCreate ? inlineAdd : undefined,
        path,
        preferenceKey,
        searching,
        step: limit,
        table,
      });
    });

  return {
    counts: Object.fromEntries(counted.map(({ group }) => [group.key, group.count])),
    docs: counted.flatMap(({ data }) => (data?.docs ?? []) as Row[]),
    lastChange: isPartial ? await findLastChange({ collectionConfig, req, where }) : undefined,
    pagedGroups: !fixed && layout.totalPages > 1,
    query: {
      collectionSlug,
      columns,
      enableRowSelections,
      groupBy,
      limit,
      locale: req.locale ?? undefined,
      sort,
      viewType,
      where: toPlain(where),
    },
    Table,
    totalDocs,
  };
}

function renderGroup({
  access,
  canCreate,
  collapsed,
  data,
  group,
  hasMany,
  inlineAdd,
  path,
  preferenceKey,
  searching,
  step,
  table,
}: {
  access: DeleteAccess;
  canCreate: boolean;
  collapsed: boolean;
  data?: PaginatedDocs;
  group: LaidOutGroup & { count: number };
  hasMany: boolean;
  inlineAdd?: (group?: Record<string, unknown>) => InlineAddSetup;
  path: string;
  preferenceKey: string;
  searching: boolean;
  step: number;
  table: Omit<GroupTableProps, 'group'>;
}): ReactNode {
  const collectionSlug = table.collectionConfig.slug;
  const prefill = toPrefill(path, group.value, hasMany);

  return (
    <GroupSection
      access={access}
      canCreate={canCreate}
      inlineAdd={inlineAdd?.(prefill)}
      collapsed={collapsed}
      collectionSlug={collectionSlug}
      color={group.color}
      count={group.count}
      data={data}
      groupKey={group.key}
      key={searching ? `${group.key}:search` : group.key}
      label={group.label}
      prefill={prefill}
      preferenceKey={preferenceKey}
      step={step}
      tableId={`payload-table-${collectionSlug}-${encodeURIComponent(group.key)}`}
      value={toPlain(group.value ?? null)}
      viewType={table.viewType}
      where={toPlain(buildGroupWhere(undefined, path, group.value)) as Where}
    >
      {collapsed || group.count === 0 ? null : renderGroupTable({ ...table, data, group })}
    </GroupSection>
  );
}

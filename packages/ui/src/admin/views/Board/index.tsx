import './BoardView.css';

import { getColumns, renderTable } from '@payloadcms/ui/rsc';
import { LIST_DEFAULT_LIMIT } from 'frogbot';
import { type AdminViewServerProps, getFieldByPath, type PayloadComponent } from 'payload';
import { getFromImportMap, transformColumnsToSearchParams } from 'payload/shared';
import type { ComponentType } from 'react';

import { pickLexicalIndex } from '../../elements/CommandPalette/buildPaletteModel.js';
import { getOptionColors } from '../../fields/optionColor.js';
import { getCardThumbnailPopulate, resolveCardThumbnail } from '../cards/thumbnail.js';
import { getActiveViewSlug, resolveCollectionViews, withPageProps } from '../collectionViews.js';
import { CollectionViewShell } from '../CollectionViewShell.js';
import { deleteAccess } from '../deleteAccess.js';
import { canUpdateField } from '../fieldPermissions.js';
import { getCollapsedKey } from '../groups/keys.js';
import { resolveGroupField, resolveGroups } from '../groups/resolve.js';
import { resolveViewColumnPreferences, type ViewColumnsSource } from '../preferences.js';
import { canTrash } from '../trashAccess.js';
import { resolveViewSetup } from '../viewSetup.js';
import { BoardViewClient, type BoardViewClientProps } from './BoardView.client.js';
import {
  type BoardPreferenceValue,
  getBoardColumnState,
  getBoardGroupBy,
  resolveBoardGroupBy,
  resolveBoardSort,
} from './data.js';
import { getInlineAdd } from './inlineAdd.js';

export async function BoardView(input: AdminViewServerProps) {
  const props = await withPageProps(input);
  const { clientConfig, collectionConfig, collectionSlug, importMap, initPageResult, payload } =
    props;

  if (!collectionConfig || !collectionSlug) return null;
  const { runtime, views } = await resolveCollectionViews(props);
  const activeSlug = getActiveViewSlug(props) ?? runtime[0]?.slug;
  const board = runtime.find(
    ({ slug }) => slug === activeSlug && views.some((item) => item.slug === slug),
  );

  if (!board || board.type !== 'board') return props.server.notFound();
  const orderField = views.find(({ slug }) => slug === board.slug)?.orderField;
  if (!orderField) return props.server.notFound();
  const setup = await resolveViewSetup({
    collectionSlug,
    query: initPageResult.req.query ?? {},
    req: initPageResult.req,
    viewSlug: board.slug,
  });

  const query = setup.query as { columns?: unknown; groupBy?: unknown; sort?: unknown };
  const hasQueryGroupBy = Object.prototype.hasOwnProperty.call(query, 'groupBy');
  const queryGroupBy = typeof query.groupBy === 'string' ? query.groupBy : undefined;
  const querySort =
    typeof query.sort === 'string' ||
    (Array.isArray(query.sort) && query.sort.every((value) => typeof value === 'string'))
      ? query.sort
      : undefined;

  const queryColumns =
    typeof query.columns === 'string' || Array.isArray(query.columns)
      ? (query.columns as ViewColumnsSource)
      : undefined;

  const preferenceValue = setup.preference as BoardPreferenceValue | undefined;

  const selectedGroupBy = resolveBoardGroupBy({
    configuredGroupBy: board.groupBy,
    hasQueryGroupBy,
    queryGroupBy,
  });

  const selectedSort = resolveBoardSort({
    defaultSort: board.defaultSort,
    orderField,
    querySort,
    viewSlug: board.slug,
  });

  const groupBy = getBoardGroupBy(selectedGroupBy);
  const permissions = initPageResult.permissions.collections?.[collectionSlug];
  const clientCollectionConfig = clientConfig.collections.find(
    ({ slug }) => slug === collectionSlug,
  );

  const columnPreferences = resolveViewColumnPreferences({
    defaultFields: board.defaultFields,
    queryColumns,
    useAsTitle: collectionConfig.admin.useAsTitle,
  });

  const cardColumns = getColumns({
    clientConfig,
    collectionConfig: clientCollectionConfig,
    collectionSlug,
    columns: columnPreferences,
    i18n: initPageResult.req.i18n,
    permissions: initPageResult.permissions,
  });

  const { columnState } = renderTable({
    clientCollectionConfig,
    collectionConfig,
    columns: cardColumns,
    enableRowSelections: false,
    fieldPermissions: permissions?.fields,
    i18n: initPageResult.req.i18n,
    orderableFieldName: '',
    payload,
    req: initPageResult.req,
    useAsTitle: collectionConfig.admin.useAsTitle,
  });

  const { queryByGroup: _queryByGroup, ...restQuery } = setup.query;
  const initialQuery = {
    ...restQuery,
    columns: transformColumnsToSearchParams(cardColumns),
    groupBy: selectedGroupBy,
    sort: selectedSort,
  };

  if (!groupBy) {
    return (
      <CollectionViewShell
        {...props}
        columnState={columnState}
        query={initialQuery}
        enableSort
        manualSortField={orderField}
        preference={setup.preference}
        preferenceKey={setup.preferenceKey}
        view={board}
        views={views}
      >
        <div className="collection-board__empty">Choose a group field to use this board.</div>
      </CollectionViewShell>
    );
  }

  const useAsDone = (collectionConfig.admin.custom?.frogbot as { useAsDone?: string } | undefined)
    ?.useAsDone;

  const groupField = resolveGroupField(collectionConfig.fields, groupBy);
  if (!groupField) return props.server.notFound();
  const columns = await resolveGroups({
    collectionSlug,
    field: groupField,
    path: groupBy,
    req: initPageResult.req,
  });

  const thumbnail = resolveCardThumbnail({ collectionConfig, view: board });

  const { mode: deleteMode } = deleteAccess({
    hasDeletePermission: permissions?.delete,
    hasTrashPermission: await canTrash({ collectionSlug, req: initPageResult.req }),
    trash: collectionConfig.trash,
  });

  const colorField = board.color
    ? getFieldByPath({ fields: collectionConfig.flattenedFields, path: board.color })?.field
    : undefined;

  const resolve = <TProps extends object>(component: PayloadComponent | undefined) =>
    component
      ? getFromImportMap<ComponentType<TProps>>({
          importMap,
          PayloadComponent: component,
          schemaPath: '',
        })
      : undefined;

  return (
    <CollectionViewShell
      {...props}
      columnState={columnState}
      query={initialQuery}
      enableSort
      manualSortField={orderField}
      preference={setup.preference}
      preferenceKey={setup.preferenceKey}
      showEmptyState={false}
      view={board}
      views={views}
    >
      <BoardViewClient
        collectionSlug={collectionSlug}
        color={board.color}
        columnState={getBoardColumnState(
          preferenceValue,
          groupBy === board.groupBy
            ? (board.collapsed ?? []).map((value) => getCollapsedKey(groupField, value))
            : [],
        )}
        columns={columns}
        deleteMode={deleteMode}
        filter={board.filter}
        groupBy={groupBy}
        limit={board.pagination?.defaultLimit ?? LIST_DEFAULT_LIMIT}
        optionColors={colorField ? getOptionColors(colorField) : undefined}
        orderField={orderField}
        populate={getCardThumbnailPopulate({
          collectionConfig,
          collections: payload.config.collections,
          thumbnail,
        })}
        searchIndex={pickLexicalIndex(collectionConfig)}
        thumbnail={thumbnail}
        viewSlug={board.slug}
        canCreate={Boolean(permissions?.create)}
        canToggleDone={Boolean(
          permissions?.update && useAsDone && canUpdateField(permissions.fields, useAsDone),
        )}
        inlineAdd={{
          ...getInlineAdd({ collectionConfig, groupBy, permissions }),
          ...(board.inlineAdd === false ? { inline: false } : {}),
        }}
        canUpdate={Boolean(permissions?.update && canUpdateField(permissions.fields, groupBy))}
        Card={resolve<
          NonNullable<BoardViewClientProps['Card']> extends ComponentType<infer P> ? P : never
        >(board.components?.Card)}
        ColumnHeader={resolve<
          NonNullable<BoardViewClientProps['ColumnHeader']> extends ComponentType<infer P>
            ? P
            : never
        >(board.components?.ColumnHeader)}
      />
    </CollectionViewShell>
  );
}

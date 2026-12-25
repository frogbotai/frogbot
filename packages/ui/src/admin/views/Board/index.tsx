import './BoardView.css';

import { LIST_DEFAULT_LIMIT } from 'frogbot';
import { type AdminViewServerProps, getFieldByPath, type PayloadComponent } from 'payload';
import { getFromImportMap, transformColumnsToSearchParams } from 'payload/shared';
import type { ComponentType } from 'react';

import { pickLexicalIndex } from '../../elements/CommandPalette/buildPaletteModel.js';
import { getOptionColors } from '../../fields/optionColor.js';
import { getCardThumbnailPopulate, resolveCardThumbnail } from '../cards/thumbnail.js';
import { findActiveView, withPageProps } from '../collectionViews.js';
import { CollectionViewShell } from '../CollectionViewShell.js';
import { deleteAccess } from '../deleteAccess.js';
import { canUpdateField } from '../fieldPermissions.js';
import { getCollapsedKey } from '../groups/keys.js';
import {
  groupByPath,
  resolveGroupBy,
  resolveGroupField,
  resolveGroups,
} from '../groups/resolve.js';
import { canTrash } from '../trashAccess.js';
import { buildViewColumns } from '../viewColumns.js';
import { resolveViewSetup } from '../viewSetup.js';
import { BoardViewClient, type BoardViewClientProps } from './BoardView.client.js';
import { type BoardPreferenceValue, getBoardColumnState, resolveBoardSort } from './data.js';
import { getInlineAdd } from './inlineAdd.js';

export async function BoardView(input: AdminViewServerProps) {
  const props = await withPageProps(input);
  const { clientConfig, collectionConfig, collectionSlug, importMap, initPageResult, payload } =
    props;

  if (!collectionConfig || !collectionSlug) return null;
  const active = await findActiveView(props, 'board');
  if (!active) return props.server.notFound();

  const { view: board, views } = active;
  const orderField = views.find(({ slug }) => slug === board.slug)?.orderField;
  if (!orderField) return props.server.notFound();
  const setup = await resolveViewSetup({
    collectionSlug,
    query: initPageResult.req.query ?? {},
    req: initPageResult.req,
    viewSlug: board.slug,
  });

  const query = setup.query as { sort?: unknown };
  const querySort =
    typeof query.sort === 'string' ||
    (Array.isArray(query.sort) && query.sort.every((value) => typeof value === 'string'))
      ? query.sort
      : undefined;

  const preferenceValue = setup.preference as BoardPreferenceValue | undefined;

  const selectedGroupBy = resolveGroupBy({
    configuredGroupBy: board.groupBy,
    query: setup.query,
  });

  const selectedSort = resolveBoardSort({
    defaultSort: board.defaultSort,
    orderField,
    querySort,
  });

  const groupBy = groupByPath(selectedGroupBy);
  const permissions = initPageResult.permissions.collections?.[collectionSlug];
  const { columns: cardColumns, columnState } = buildViewColumns({
    clientConfig,
    collectionConfig,
    defaultFields: board.defaultFields,
    initPageResult,
    query: setup.query,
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

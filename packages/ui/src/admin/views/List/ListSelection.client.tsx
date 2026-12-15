'use client';

import './ListSelection.css';

import {
  ListSelection as PayloadListSelection,
  parseSearchParams,
  useAuth,
  useListQuery,
  useRouteCache,
  useRouter,
  useSearchParams,
  useSelection,
} from '@payloadcms/ui';
import { combineWhereConstraints } from 'payload/shared';
import * as qs from 'qs-esm';
import type { ComponentProps, ReactNode } from 'react';

import { DeleteMany } from './DeleteMany.client.js';

export type ListSelectionProps = ComponentProps<typeof PayloadListSelection>;

/**
 * The bar a list shows while records are selected: Payload's count, Select all and bulk edit,
 * publish and restore, then FrogBot's Delete, which names the operation it will run.
 */
export function ListSelection(props: ListSelectionProps): ReactNode {
  const { collectionConfig, disableBulkDelete, modalPrefix, viewType, where } = props;
  const { count, selectAll, selectedIDs, toggleAll } = useSelection();
  const { permissions } = useAuth();
  const { baseFilter, query } = useListQuery();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { clearRouteCache } = useRouteCache();

  if (!count || !collectionConfig) return null;

  const hasDeletePermission =
    props.hasDeletePermission ?? Boolean(permissions?.collections?.[collectionConfig.slug]?.delete);

  const hasTrashPermission = props.hasTrashPermission ?? hasDeletePermission;
  const all = (selectAll as string) === 'allAvailable';

  const canDelete =
    !disableBulkDelete &&
    (viewType === 'trash' ? hasDeletePermission : hasDeletePermission || hasTrashPermission);

  const combined = combineWhereConstraints([baseFilter, query?.where, where]);

  const deleted = () => {
    toggleAll();

    void router.replace(
      qs.stringify(
        { ...parseSearchParams(searchParams), page: all ? '1' : undefined },
        { addQueryPrefix: true },
      ),
    );

    clearRouteCache();
  };

  return (
    <div className="fb-list-selection">
      <PayloadListSelection {...props} disableBulkDelete />
      {canDelete ? (
        <DeleteMany
          collectionSlug={collectionConfig.slug}
          hasDeletePermission={hasDeletePermission}
          hasTrashPermission={hasTrashPermission}
          modalPrefix={modalPrefix}
          onDeleted={deleted}
          selection={{ all, count, ids: all ? [] : selectedIDs }}
          viewType={viewType}
          where={Object.keys(combined).length > 0 ? combined : undefined}
        />
      ) : null}
    </div>
  );
}

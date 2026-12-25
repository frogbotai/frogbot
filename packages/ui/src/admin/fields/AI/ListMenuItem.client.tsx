'use client';

import { getTranslation } from '@payloadcms/translations';
import {
  PopupList,
  useAuth,
  useConfig,
  useListDrawerContext,
  useListQuery,
  useSelection,
  useTranslation,
} from '@payloadcms/ui';
import type { ViewTypes } from 'payload';
import { type ReactNode, useState } from 'react';

import { useRefreshNow } from '../../views/records/useLiveRefresh.js';
import { type AIBulkField, aiBulkMenuFields, type AIBulkScope, aiBulkScope } from './bulk.js';
import { AIBulkDialog } from './BulkDialog.client.js';

export function AIFieldListMenuItem({
  collectionSlug,
  field,
}: {
  collectionSlug: string;
  field: AIBulkField;
}): ReactNode {
  const { getEntityConfig } = useConfig();
  const { query } = useListQuery();
  const { selectAll, selectedIDs, toggleAll } = useSelection();
  const { i18n } = useTranslation();
  const [, refreshNow] = useRefreshNow();
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<AIBulkScope>();

  const openDialog = () => {
    const collectionConfig = getEntityConfig({ collectionSlug });

    setScope(aiBulkScope({ collectionConfig, query, selectAll, selectedIDs }));
    setOpen(true);
  };

  const done = () => {
    if (scope?.hasSelection) toggleAll();

    refreshNow();
  };

  return (
    <>
      <PopupList.Button onClick={openDialog}>
        Regenerate {getTranslation(field.label || field.name, i18n)}…
      </PopupList.Button>
      {scope && (
        <AIBulkDialog
          collectionSlug={collectionSlug}
          field={field}
          onDone={done}
          onOpenChange={setOpen}
          open={open}
          scope={scope}
        />
      )}
    </>
  );
}

/** The list menu's items for the AI fields this person can run again; none in a drawer or the trash. */
export function useAIListMenuItems({
  collectionSlug,
  viewType,
}: {
  collectionSlug: string;
  viewType?: ViewTypes;
}): ReactNode[] {
  const { permissions } = useAuth();
  const { getEntityConfig } = useConfig();
  const { isInDrawer } = useListDrawerContext();

  const fields = aiBulkMenuFields({
    canUpdate: Boolean(permissions?.collections?.[collectionSlug]?.update),
    fields: getEntityConfig({ collectionSlug }).fields,
    isInDrawer: Boolean(isInDrawer),
    viewType,
  });

  return fields.map((field) => (
    <AIFieldListMenuItem
      collectionSlug={collectionSlug}
      field={field}
      key={`ai-bulk-${field.name}`}
    />
  ));
}

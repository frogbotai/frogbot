'use client';

import './GroupSection.css';

import {
  Button,
  ChevronIcon,
  SelectionProvider,
  TableSection,
  useConfig,
  useDocumentDrawer,
  usePreferences,
} from '@payloadcms/ui';
import type { OptionColor } from 'frogbot';
import type { PaginatedDocs, ViewTypes, Where } from 'payload';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { OptionPill } from '../../../components/option-pill.js';
import { useDelayedFlag } from '../../../hooks/use-delayed-flag.js';
import PlusSignIcon from '../../../icons/icons/PlusSignIcon.js';
import type { DeleteAccess } from '../deleteAccess.js';
import { toggleCollapsed } from '../groups/layout.js';
import { onPreferenceReset } from '../preferences.js';
import { useRefreshNow } from '../records/useLiveRefresh.js';
import { PROGRESS_DELAY } from '../states/useViewStates.js';
import { GroupLoadMore } from './GroupLoadMore.client.js';
import { InlineAddRows } from './InlineAdd.client.js';
import type { InlineAddSetup } from './inlineAddFields.js';
import { ListSkeleton } from './ListSkeleton.js';
import { ListSelection } from './selection/ListSelection.client.js';

const baseClass = 'fb-list-group';

export type GroupSectionProps = {
  /** What the user may delete, so the group's selection offers only what the server allows. */
  access: DeleteAccess;
  canCreate: boolean;
  children?: ReactNode;
  collapsed: boolean;
  collectionSlug: string;
  color?: OptionColor;
  count: number;
  /** The group's page of rows; absent while collapsed or empty. */
  data?: PaginatedDocs;
  groupKey: string;
  /** The group's "+ Add" row; absent when the list adds no rows inline. */
  inlineAdd?: InlineAddSetup;
  label: string;
  /** The preference that keeps the view's collapsed groups. */
  preferenceKey: string;
  /** The group's value as create data; absent for "No value". */
  prefill?: Record<string, unknown>;
  /** How many more rows "Load more" asks for: the list's page size. */
  step: number;
  tableId: string;
  viewType?: ViewTypes;
  where: Where;
};

/**
 * One group of the grouped list, in Payload's table section: a header with a collapse chevron,
 * the label, the count, the group's selection and page controls, and "+ Add" prefilled with the
 * group's value. An expanded group ends with an add row that saves in place; the header's "+ Add"
 * opens it, or the create form while the group is collapsed or adds nothing inline. Collapsing
 * is saved per user per view. Selecting across pages is off, because
 * Payload's bulk delete would drop the group's filter and delete matching rows in every group.
 */
export function GroupSection({
  access,
  canCreate,
  children,
  collapsed: initialCollapsed,
  collectionSlug,
  color,
  count,
  data,
  groupKey,
  inlineAdd,
  label,
  preferenceKey,
  prefill,
  step,
  tableId,
  viewType,
  where,
}: GroupSectionProps) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [opening, loadRows] = useRefreshNow();
  const [, refreshNow] = useRefreshNow();
  const skeleton = useDelayedFlag(opening, PROGRESS_DELAY);
  const { setPreference } = usePreferences();
  const { getEntityConfig } = useConfig();
  const [CreateDrawer, , drawer] = useDocumentDrawer({ collectionSlug });
  const collectionConfig = getEntityConfig({ collectionSlug });
  const contentId = `${tableId}-content`;
  const contentRef = useRef<HTMLDivElement>(null);
  const [openSignal, setOpenSignal] = useState(0);

  useEffect(() => onPreferenceReset(preferenceKey, () => setCollapsed(false)), [preferenceKey]);

  const toggle = async () => {
    const next = !collapsed;

    setCollapsed(next);

    await setPreference<Record<string, unknown>>(preferenceKey, (current) => ({
      ...current,
      collapsed: toggleCollapsed(current?.collapsed, groupKey, next),
    }));

    if (!next && !children && count > 0) loadRows();
  };

  const docs = data?.docs ?? [];

  return (
    <TableSection
      className={[
        'table-wrap',
        'table-wrap--group-by',
        baseClass,
        collapsed && `${baseClass}--collapsed`,
      ]
        .filter(Boolean)
        .join(' ')}
      data-group-id={groupKey}
    >
      <SelectionProvider docs={docs} totalDocs={data?.totalDocs ?? 0}>
        <TableSection.Header className={`${baseClass}__header`}>
          <button
            aria-controls={contentId}
            aria-expanded={!collapsed}
            aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${label}`}
            className={`${baseClass}__toggle fb-slide-right-1`}
            onClick={() => void toggle()}
            type="button"
          >
            <ChevronIcon direction={collapsed ? 'right' : 'down'} size={16} />
          </button>
          <h4 className={`${baseClass}__heading`}>
            {color ? <OptionPill color={color}>{label}</OptionPill> : label}
            <span className={`${baseClass}__count`}>{count}</span>
          </h4>
          {!collapsed && docs.length > 0 ? (
            <ListSelection
              collectionConfig={collectionConfig}
              hasDeletePermission={access.hasDeletePermission}
              hasTrashPermission={access.hasTrashPermission}
              label={label}
              modalPrefix={groupKey}
              showSelectAllAcrossPages={false}
              viewType={viewType}
              where={where}
            />
          ) : null}
          {canCreate ? (
            <Button
              aria-label={`Add to ${label}`}
              buttonStyle="ghost"
              className={`${baseClass}__add`}
              icon={<PlusSignIcon aria-hidden size={16} />}
              iconPosition="left"
              onClick={() =>
                inlineAdd && !collapsed
                  ? setOpenSignal((signal) => signal + 1)
                  : drawer.openDrawer()
              }
            >
              Add
            </Button>
          ) : null}
        </TableSection.Header>
        {!collapsed && (children || (inlineAdd && count === 0)) ? (
          <TableSection.Content>
            <div id={contentId} ref={contentRef}>
              {children}
              {data ? (
                <GroupLoadMore
                  containerRef={contentRef}
                  groupKey={groupKey}
                  shown={data.docs.length}
                  step={step}
                  total={data.totalDocs}
                />
              ) : null}
              {inlineAdd ? (
                <InlineAddRows
                  autoOpen={count === 0}
                  collectionSlug={collectionSlug}
                  containerRef={contentRef}
                  openSignal={openSignal}
                  deleteMode={access.mode}
                  setup={inlineAdd}
                />
              ) : null}
            </div>
          </TableSection.Content>
        ) : !collapsed && skeleton ? (
          <TableSection.Content>
            <div id={contentId}>
              <ListSkeleton header={false} rows={Math.min(3, count)} />
            </div>
          </TableSection.Content>
        ) : (
          <div hidden id={contentId} />
        )}
      </SelectionProvider>
      {canCreate ? (
        <CreateDrawer
          initialData={prefill}
          redirectAfterCreate={false}
          onSave={() => {
            drawer.closeDrawer();
            refreshNow();
          }}
        />
      ) : null}
    </TableSection>
  );
}

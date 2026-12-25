'use client';

import './ViewControls.css';

import { getTranslation } from '@payloadcms/translations';
import {
  AnimateHeight,
  ListControls,
  useListQuery,
  useTranslation,
  useWindowInfo,
} from '@payloadcms/ui';
import type { ClientField } from 'payload';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { filterIcon } from '../../../icons/icons/FilterIcon.js';
import { layersIcon } from '../../../icons/icons/LayersIcon.js';
import { transferIcon } from '../../../icons/icons/TransferIcon.js';
import XIcon from '../../../icons/icons/XIcon.js';
import { type Translate } from '../notify.js';
import { DisplayControl } from './DisplayControl.client.js';
import { FilterBuilder, useFilterFields } from './FilterBuilder.client.js';
import { countFilters } from './filterRows.js';
import { MobileViewControls } from './MobileViewControls.client.js';
import { SortBuilder } from './SortBuilder.client.js';
import { iconMask, toolbarState, type ViewDefaults } from './toolbarState.js';

const baseClass = 'view-controls';

const PHONE_WIDTH = 640;

const icons = {
  filters: iconMask(filterIcon),
  group: iconMask(layersIcon),
  sort: iconMask(transferIcon),
};

export type ViewControlsProps = React.ComponentProps<typeof ListControls> & {
  /** The view's own choices for the `Display` menu, such as the list's row height. */
  displayOptions?: ReactNode;
  /** False on views that don't group, such as the calendar. */
  enableGroupBy?: boolean;
  manualSortField?: string;
  /** The bulk selection, drawn over the toolbar row in its place while it renders anything. */
  selection?: ReactNode;
  /** The view's own sort and grouping, which the clear buttons return to. */
  viewDefaults?: ViewDefaults;
};

function visibleColumns(columns: unknown): string[] {
  let list: unknown = columns;

  if (typeof columns === 'string') {
    try {
      list = JSON.parse(columns);
    } catch {
      list = columns.split(',');
    }
  }

  return Array.isArray(list)
    ? list.filter((item): item is string => typeof item === 'string' && !item.startsWith('-'))
    : [];
}

function fieldAt(fields: ClientField[], path: string): ClientField | undefined {
  const [head, ...rest] = path.split('.');
  const field = fields.find((item) => 'name' in item && item.name === head);

  if (!field || !rest.length) return field;

  return 'fields' in field && Array.isArray(field.fields)
    ? fieldAt(field.fields, rest.join('.'))
    : field;
}

function usePhoneToolbar(ref: React.RefObject<HTMLDivElement | null>): boolean {
  const {
    breakpoints: { s: smallBreak },
  } = useWindowInfo();

  const [phone, setPhone] = useState(Boolean(smallBreak));

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;

    const measure = () => setPhone(element.clientWidth < PHONE_WIDTH);

    measure();
    const observer = new ResizeObserver(measure);

    observer.observe(element);

    return () => observer.disconnect();
  }, [ref]);

  return phone;
}

function ClearButton({
  kind,
  label,
  onClick,
}: {
  kind: string;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      aria-label={label}
      className={`fb-tool-clear fb-tool-clear--${kind} fb-slide-none`}
      onClick={onClick}
      title={label}
      type="button"
    >
      <XIcon aria-hidden size={14} />
    </button>
  );
}

/**
 * Payload's list controls as one toolbar row: Filters, Group, Sort and Display as small buttons
 * that show what is active (`Filters · 2`, `Sort · Due date`, the grouping), each with a clear
 * button, and the create button. Narrow toolbars keep only the icons, with a dot on active ones;
 * below 640 px the phone toolbar takes over. It also draws the panels Payload leaves to the view:
 * the sort builder and the filter builder.
 */
export const ViewControls: React.FC<ViewControlsProps> = ({
  displayOptions,
  enableGroupBy = true,
  manualSortField,
  selection,
  viewDefaults,
  ...props
}) => {
  const {
    beforeActions,
    collectionConfig,
    enableColumns = true,
    enableSort = false,
    layoutToggle,
  } = props;

  const wrapperRef = useRef<HTMLDivElement>(null);
  const [sortExpanded, setSortExpanded] = useState(false);
  const [whereOpen, setWhereOpen] = useState(false);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const [row, setRow] = useState<HTMLElement | null>(null);
  const { query, refineListData } = useListQuery();
  const { i18n } = useTranslation();
  const t = i18n.t as Translate;
  const phone = usePhoneToolbar(wrapperRef);
  const filterFields = useFilterFields(collectionConfig.slug, collectionConfig.fields);
  const filterCount = useMemo(() => {
    const kinds = new Map(filterFields.map(({ kind, value }) => [value, kind]));

    return countFilters(query?.where, (path) => kinds.get(path));
  }, [filterFields, query?.where]);

  const state = toolbarState({
    defaults: viewDefaults,
    filters: filterCount,
    groupBy: enableGroupBy ? query?.groupBy : undefined,
    manualField: manualSortField,
    sort: enableSort ? query?.sort : undefined,
  });

  const sortField = state.sort ? fieldAt(collectionConfig.fields, state.sort) : undefined;
  const translated =
    sortField && 'label' in sortField && sortField.label
      ? getTranslation(sortField.label as Parameters<typeof getTranslation>[0], i18n)
      : undefined;

  const sortLabel = typeof translated === 'string' ? translated : state.sort;

  const clear = {
    filters: () => void refineListData({ page: 1, where: {} }),
    group: () => void refineListData({ groupBy: viewDefaults?.groupBy ?? '', page: 1 }),
    sort: () => void refineListData({ page: 1, sort: viewDefaults?.sort || manualSortField || '' }),
  };

  useLayoutEffect(() => {
    setRow(
      wrapperRef.current?.querySelector<HTMLElement>(
        phone ? '.fb-phone-tools' : '.list-controls__search-row',
      ) ?? null,
    );
  }, [phone]);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper || phone) return;

    const decorate = () => {
      const tools: Array<[string, string, boolean, string | undefined]> = [
        [
          '#toggle-list-filters',
          icons.filters,
          state.filters > 0,
          state.filters ? String(state.filters) : undefined,
        ],
        ['#toggle-group-by', icons.group, Boolean(state.group), undefined],
        ['#toggle-list-sort', icons.sort, Boolean(state.sort), sortLabel],
      ];

      for (const [selector, icon, active, value] of tools) {
        const button = wrapper.querySelector<HTMLElement>(selector);
        const label = button?.querySelector<HTMLElement>('.btn__label');
        if (!button || !label) continue;

        button.classList.add('fb-tool');
        button.style.setProperty('--fb-tool-icon', icon);
        button.title = label.textContent?.trim() ?? '';
        if (active) button.dataset.active = '';
        else delete button.dataset.active;
        const key = selector === '#toggle-list-filters' ? 'count' : 'value';

        if (value) label.dataset[key] = value;
        else delete label.dataset[key];
      }
    };

    const read = () => {
      const button = wrapper.querySelector('#toggle-list-sort');
      setSortExpanded(button?.getAttribute('aria-expanded') === 'true');
      setActions(wrapper.querySelector<HTMLElement>('.list-controls__actions'));
      decorate();
    };

    read();
    const observer = new MutationObserver(read);

    observer.observe(wrapper, {
      attributeFilter: ['aria-expanded'],
      attributes: true,
      childList: true,
      subtree: true,
    });

    return () => observer.disconnect();
  }, [phone, sortLabel, state.filters, state.group, state.sort]);

  const display = <DisplayControl columns={enableColumns} key="display" options={displayOptions} />;
  const phoneExtras =
    (props.hasDeletePermission && collectionConfig.trash && props.viewType === 'trash') ||
    (collectionConfig.enableQueryPresets && !props.disableQueryPresets);

  return (
    <div className={baseClass} data-phone={phone ? '' : undefined} ref={wrapperRef}>
      {phone ? (
        <MobileViewControls
          display={displayOptions}
          enableColumns={enableColumns}
          enableGroupBy={enableGroupBy}
          enableSort={enableSort}
          fields={collectionConfig.fields}
          filterCount={filterCount}
          listMenuItems={props.listMenuItems}
          manualSortField={manualSortField}
          onWhereToggle={() => setWhereOpen((open) => !open)}
          toolbar={beforeActions}
          whereOpen={whereOpen}
          collectionSlug={collectionConfig.slug}
        >
          {layoutToggle}
        </MobileViewControls>
      ) : null}
      {phone && phoneExtras ? (
        <div className="fb-phone-tools__extras">
          <ListControls
            {...props}
            beforeActions={undefined}
            enableColumns={false}
            enableFilters={false}
            enableSort={false}
            hasCreatePermission={false}
            layoutToggle={undefined}
            listMenuItems={undefined}
          />
        </div>
      ) : null}
      {phone ? null : (
        <ListControls
          {...props}
          beforeActions={undefined}
          enableColumns={false}
          isWhereOpen={whereOpen}
          layoutToggle={
            <>
              {beforeActions?.length ? (
                <div className={`${baseClass}__toolbar`}>{beforeActions}</div>
              ) : null}
              {display}
              {layoutToggle}
            </>
          }
          wherePanelID="list-controls-where"
          onWhereToggle={() => setWhereOpen((open) => !open)}
        />
      )}
      {!phone && actions
        ? createPortal(
            <>
              {state.filters ? (
                <ClearButton
                  kind="filters"
                  label={t('frogbot:clearFilters')}
                  onClick={clear.filters}
                />
              ) : null}
              {state.group ? (
                <ClearButton
                  kind="group"
                  label={t('frogbot:clearGrouping')}
                  onClick={clear.group}
                />
              ) : null}
              {state.sort ? (
                <ClearButton kind="sort" label={t('frogbot:clearSort')} onClick={clear.sort} />
              ) : null}
            </>,
            actions,
            'view-controls-clear',
          )
        : null}
      {selection && row
        ? createPortal(
            <div className={`${baseClass}__selection`}>{selection}</div>,
            row,
            'view-controls-selection',
          )
        : null}
      {props.enableFilters !== false && whereOpen ? (
        <div className={`${baseClass}__where`} id="list-controls-where">
          <FilterBuilder
            collectionSlug={collectionConfig.slug}
            columns={visibleColumns(query?.columns)}
            fields={collectionConfig.fields}
          />
        </div>
      ) : null}
      {enableSort && !phone && (
        <AnimateHeight
          className={`${baseClass}__sort`}
          height={sortExpanded ? 'auto' : 0}
          id="list-controls-sort"
        >
          <SortBuilder
            collectionSlug={collectionConfig.slug}
            fields={collectionConfig.fields}
            manualField={manualSortField}
          />
        </AnimateHeight>
      )}
    </div>
  );
};

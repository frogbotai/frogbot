'use client';

import './ViewControls.css';

import { AnimateHeight, ListControls, useListQuery, useWindowInfo } from '@payloadcms/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { FilterBuilder, useFilterFields } from './FilterBuilder.client.js';
import { countFilters } from './filterRows.js';
import { SortBuilder } from './SortBuilder.client.js';

const baseClass = 'view-controls';

export type ViewControlsProps = React.ComponentProps<typeof ListControls> & {
  manualSortField?: string;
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

/**
 * Payload's list controls, plus the panels FrogBot draws for its buttons: the sort builder its Sort
 * button opens (Payload 4 renders the button but leaves the panel to the view) and the filter
 * builder its Filters button opens, with the number of active filters on the button. On a phone
 * Payload drops `beforeActions`, so they join the row of control buttons here instead of taking a
 * row of their own.
 */
export const ViewControls: React.FC<ViewControlsProps> = ({ manualSortField, ...props }) => {
  const { beforeActions, collectionConfig, enableSort = false } = props;
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [sortExpanded, setSortExpanded] = useState(false);
  const [whereOpen, setWhereOpen] = useState(false);
  const { query } = useListQuery();
  const filterFields = useFilterFields(collectionConfig.slug, collectionConfig.fields);
  const filterCount = useMemo(() => {
    const kinds = new Map(filterFields.map(({ kind, value }) => [value, kind]));

    return countFilters(query?.where, (path) => kinds.get(path));
  }, [filterFields, query?.where]);

  useEffect(() => {
    const button = wrapperRef.current?.querySelector<HTMLElement>(
      '#toggle-list-filters .btn__label',
    );

    if (!button) return;
    if (filterCount) button.dataset.count = String(filterCount);
    else delete button.dataset.count;
  }, [filterCount]);

  const [actions, setActions] = useState<HTMLElement | null>(null);
  const {
    breakpoints: { s: smallBreak },
  } = useWindowInfo();

  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;

    const readSortExpanded = () => {
      const button = wrapper.querySelector('#toggle-list-sort');
      setSortExpanded(button?.getAttribute('aria-expanded') === 'true');
      setActions(wrapper.querySelector<HTMLElement>('.list-controls__actions'));
    };

    readSortExpanded();
    const observer = new MutationObserver(readSortExpanded);

    observer.observe(wrapper, {
      attributeFilter: ['aria-expanded'],
      attributes: true,
      childList: true,
      subtree: true,
    });

    return () => observer.disconnect();
  }, []);

  return (
    <div className={baseClass} ref={wrapperRef}>
      <ListControls
        {...props}
        isWhereOpen={whereOpen}
        wherePanelID="list-controls-where"
        onWhereToggle={() => setWhereOpen((open) => !open)}
      />
      {smallBreak && actions && beforeActions
        ? createPortal(
            <div className={`${baseClass}__toolbar`}>{beforeActions}</div>,
            actions,
            'view-controls-toolbar',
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
      {enableSort && (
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

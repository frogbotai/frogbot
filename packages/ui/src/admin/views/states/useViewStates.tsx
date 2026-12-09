'use client';

import { getTranslation } from '@payloadcms/translations';
import { useListQuery, useTranslation } from '@payloadcms/ui';
import type { ClientCollectionConfig } from 'payload';
import { type ReactNode, useContext } from 'react';

import { useDelayedFlag, type ViewRecordsStatus } from '../records/useViewRecords.js';
import { ViewSlotsContext } from './ViewSlots.js';
import { getEmptyReason, ViewBusy, ViewEmpty, ViewError, ViewProgress } from './ViewStates.js';

const SEARCH_CLEAR = 'main.collection-view #search-filter-input ~ .search-input__clear';

/** A skeleton waits this long before it shows, so a fast load never flashes one. */
export const SKELETON_DELAY = 200;
/** Once shown, a skeleton stays at least this long, so it never blinks away. */
export const SKELETON_HOLD = 300;
/** The progress bar waits this long before it runs over a refetch. */
export const PROGRESS_DELAY = 150;

export type UseViewStatesProps = {
  collectionConfig: ClientCollectionConfig;
  /** Opens a new record, for the "nothing yet" state; left out when the person can't create. */
  onCreate?: () => void;
  /** For an empty range: the next record's date and how to go there. */
  next?: { date: string; go: () => void };
  /** For an empty range with no next record: whether the collection has any record at all. */
  ranged?: boolean;
  /** The range in words, such as `this week`. */
  rangeLabel?: string;
  records: { data?: unknown; error?: Error; retry: () => void; status: ViewRecordsStatus };
  /** Whether the loaded records are none. */
  isEmpty: boolean;
  timeZone?: string;
  /** `pill` keeps a grid usable around the empty state; `block` takes its place. */
  variant: 'block' | 'pill';
};

/** Clears the view's search and the person's filters, the way the search box's own × does. */
export function useClearQuery(): () => void {
  const { hasActiveFilters, query, refineListData } = useListQuery();
  const search = typeof query.search === 'string' ? query.search : undefined;

  return () => {
    if (hasActiveFilters) void refineListData({ where: {} });
    if (!search?.trim()) return;

    const clearInput = document.querySelector<HTMLButtonElement>(SEARCH_CLEAR);

    if (clearInput) clearInput.click();
    else void refineListData({ search: '' });
  };
}

/** What a view draws for its records' state, from one place for every view. */
export type ViewStates = {
  /** The overlay takes the records' place: a failed first load, or the view's own `Loading`. */
  covering: boolean;
  /**
   * Draw the skeleton: loading has lasted past the delay, and is held for the minimum. Never set
   * when the view has its own `Loading`, which shows in `overlay` instead.
   */
  loading: boolean;
  /** Over or in place of the records: the error block, the empty state or the view's `Loading`. */
  overlay?: ReactNode;
  /** Old records are on screen while new ones load. */
  refreshing: boolean;
  /** For above the records: the live message, the progress bar and a failed refresh's banner. */
  status: ReactNode;
};

/** The loading, empty and error states a view shows for its records. */
export function useViewStates({
  collectionConfig,
  isEmpty,
  next,
  onCreate,
  rangeLabel,
  ranged,
  records,
  timeZone,
  variant,
}: UseViewStatesProps): ViewStates {
  const { i18n } = useTranslation();
  const { Loading: customLoading, NoResults: custom } = useContext(ViewSlotsContext);
  const { hasActiveFilters, query } = useListQuery();
  const loading = useDelayedFlag(records.status === 'loading', SKELETON_DELAY, SKELETON_HOLD);
  const progress = useDelayedFlag(records.status === 'refreshing', PROGRESS_DELAY);
  const plural = getTranslation(collectionConfig.labels.plural, i18n).toLowerCase();
  const singular = getTranslation(collectionConfig.labels.singular, i18n).toLowerCase();
  const search = typeof query.search === 'string' ? query.search : undefined;
  const hasData = records.data !== undefined;
  const reason = getEmptyReason({ hasFilters: hasActiveFilters, ranged, search });

  const clear = useClearQuery();

  const action = (() => {
    if (reason === 'search' || reason === 'filters') {
      return {
        label:
          search?.trim() && hasActiveFilters
            ? 'Clear search and filters'
            : reason === 'search'
              ? 'Clear search'
              : 'Clear filters',
        onClick: clear,
      };
    }

    if (reason === 'range') {
      return next
        ? {
            label: `Next: ${new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'short', timeZone }).format(new Date(next.date))} →`,
            onClick: next.go,
          }
        : undefined;
    }

    return onCreate ? { label: `New ${singular}`, onClick: onCreate } : undefined;
  })();

  const failed = records.status === 'error';

  const empty =
    records.status === 'ready' && isEmpty ? (
      custom ? (
        <div className={`fb-view-state__custom fb-view-state__custom--${variant}`}>{custom}</div>
      ) : (
        <ViewEmpty
          action={action}
          plural={plural}
          rangeLabel={rangeLabel}
          reason={reason}
          search={search}
          variant={variant}
        />
      )
    ) : undefined;

  const error =
    failed && !hasData ? (
      <ViewError error={records.error} onRetry={records.retry} plural={plural} variant={variant} />
    ) : undefined;

  const ownLoading =
    customLoading && loading ? (
      <div className={`fb-view-state__custom fb-view-state__custom--${variant}`}>
        {customLoading}
      </div>
    ) : undefined;

  return {
    covering: Boolean(error) || Boolean(customLoading && records.status === 'loading'),
    loading: loading && !customLoading,
    overlay: error ?? empty ?? ownLoading,
    refreshing: records.status === 'refreshing',
    status: (
      <>
        <ViewBusy
          busy={records.status === 'loading' || records.status === 'refreshing'}
          plural={plural}
        />
        <ViewProgress active={progress} />
        {failed && hasData ? (
          <ViewError
            error={records.error}
            onRetry={records.retry}
            plural={plural}
            variant="banner"
          />
        ) : null}
      </>
    ),
  };
}

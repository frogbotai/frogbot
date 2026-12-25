'use client';

import { getTranslation } from '@payloadcms/translations';
import { useListQuery, useTranslation } from '@payloadcms/ui';
import type { ClientCollectionConfig } from 'payload';
import { type ReactNode, useContext } from 'react';

import { useDelayedFlag } from '../../../hooks/use-delayed-flag.js';
import type { ViewRecordsStatus } from '../records/useViewRecords.js';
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
  /** Whether the collection has records outside the range on screen. Views without a range leave it out. */
  hasAny?: boolean;
  /** For an empty range: the next record's date and how to go there. */
  next?: { date: string; go: () => void };
  /** The range in words, such as `this week`. */
  rangeLabel?: string;
  records: { data?: unknown; error?: Error; retry: () => void; status: ViewRecordsStatus };
  /** Whether the loaded records are none. */
  isEmpty: boolean;
  timeZone?: string;
  /**
   * How a failed first load and the view's own `Loading` and `NoResults` sit: `block` takes the
   * records' place, `pill` keeps the grid usable around them. A search, filter or empty range is
   * always the pill, laid over the view's own canvas.
   */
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
  /**
   * The collection has no records at all, and nothing of the app's own shows for it. The view
   * draws its empty canvas with no note, or, like the timeline, its own light prompt.
   */
  blank: boolean;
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
  hasAny,
  isEmpty,
  next,
  rangeLabel,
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
  const search = typeof query.search === 'string' ? query.search : undefined;
  const hasData = records.data !== undefined;
  const reason = getEmptyReason({ hasAny, hasFilters: hasActiveFilters, search });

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

    return next
      ? {
          label: `Next: ${new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'short', timeZone }).format(new Date(next.date))} →`,
          onClick: next.go,
        }
      : undefined;
  })();

  const failed = records.status === 'error';
  const blank = records.status === 'ready' && isEmpty && reason === 'none' && !custom;

  const empty =
    records.status === 'ready' && isEmpty ? (
      custom ? (
        <div className={`fb-view-state__custom fb-view-state__custom--${variant}`}>{custom}</div>
      ) : reason === 'none' ? undefined : (
        <ViewEmpty
          action={action}
          plural={plural}
          rangeLabel={rangeLabel}
          reason={reason}
          search={search}
          variant="pill"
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
    blank,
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

'use client';

import './ViewStates.css';

import { Button } from '@payloadcms/ui';
import type { ReactNode } from 'react';

import { EmptyState } from '../../../components/empty-state.js';
import CalendarIcon from '../../../icons/icons/CalendarIcon.js';
import FilterIcon from '../../../icons/icons/FilterIcon.js';
import InboxIcon from '../../../icons/icons/InboxIcon.js';
import InfoCircleIcon from '../../../icons/icons/InfoCircleIcon.js';
import SearchIcon from '../../../icons/icons/SearchIcon.js';

/** Why a loaded view shows nothing: no records yet, a search, the person's filters, or the range. */
export type ViewEmptyReason = 'filters' | 'none' | 'range' | 'search';

const SAFE_MESSAGE = /^[^<>{}]{1,119}$/;

/** The words a view's load error shows: the server's own when short, else a next step. */
export function describeLoadError(error: Error | undefined): string {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return "You're offline.";

  const message = error?.message.trim() ?? '';

  return message && SAFE_MESSAGE.test(message) && !/^failed to fetch$/i.test(message)
    ? message
    : 'Check your connection and try again.';
}

/** Which empty state a loaded view shows: search first, then filters, then range or none. */
export function getEmptyReason({
  hasFilters,
  ranged,
  search,
}: {
  hasFilters: boolean;
  ranged?: boolean;
  search?: string;
}): ViewEmptyReason {
  if (search?.trim()) return 'search';
  if (hasFilters) return 'filters';

  return ranged ? 'range' : 'none';
}

export type ViewEmptyProps = {
  /** The one next step: New, Clear search, Clear filters or the next record's date. */
  action?: { label: string; onClick: () => void };
  /** The collection's plural label in lower case, such as `tasks`. */
  plural: string;
  reason: ViewEmptyReason;
  /** For `range`: the range in words, such as `this week` or `Dec 6 – Jan 9`. */
  rangeLabel?: string;
  search?: string;
  /** `pill` sits small over a grid that stays usable around it. */
  variant?: 'block' | 'pill';
};

const ICONS: Record<ViewEmptyReason, ReactNode> = {
  filters: <FilterIcon />,
  none: <InboxIcon />,
  range: <CalendarIcon />,
  search: <SearchIcon />,
};

function emptyCopy({ plural, rangeLabel, reason, search }: ViewEmptyProps) {
  switch (reason) {
    case 'filters':
      return { description: 'Nothing matches these filters.', title: `No ${plural} match` };
    case 'range':
      return { title: `Nothing scheduled ${rangeLabel ?? 'here'}` };
    case 'search':
      return { description: `Nothing matches "${search?.trim()}".`, title: `No ${plural} match` };
    default:
      return {
        description: `${plural[0]?.toUpperCase()}${plural.slice(1)} you create show up here.`,
        title: `No ${plural} yet`,
      };
  }
}

/** What a loaded view with no records says: why, and one next step. */
export function ViewEmpty(props: ViewEmptyProps) {
  const { description, title } = emptyCopy(props);
  const action = props.action ? (
    <Button
      buttonStyle={props.reason === 'none' ? 'primary' : 'secondary'}
      className="fb-slide-up-1"
      margin={false}
      onClick={props.action.onClick}
    >
      {props.action.label}
    </Button>
  ) : undefined;

  if (props.variant === 'pill') {
    return (
      <div className="fb-view-state__pill" role="status">
        <span>{title}</span>
        {action}
      </div>
    );
  }

  return (
    <EmptyState
      action={action}
      className="fb-view-state__empty"
      description={description}
      icon={ICONS[props.reason]}
      role="status"
      title={title}
    />
  );
}

export type ViewErrorProps = {
  error?: Error;
  onRetry: () => void;
  /** The collection's plural label in lower case, such as `tasks`. */
  plural: string;
  /**
   * `banner` keeps the records on screen and says the refresh failed; `pill` sits small over a
   * grid, for views whose grid can be too short for the block.
   */
  variant?: 'banner' | 'block' | 'pill';
};

/** A failed load, shown in the view with Retry, never as a toast message. */
export function ViewError({ error, onRetry, plural, variant = 'block' }: ViewErrorProps) {
  const retry = (
    <Button
      buttonStyle={variant === 'block' ? 'primary' : 'secondary'}
      className="fb-slide-up-1"
      margin={false}
      onClick={onRetry}
    >
      Retry
    </Button>
  );

  if (variant === 'pill') {
    return (
      <div className="fb-view-state__pill fb-view-state__pill--error" role="alert">
        <InfoCircleIcon aria-hidden size={16} />
        <span>
          Couldn&apos;t load {plural}. {describeLoadError(error)}
        </span>
        {retry}
      </div>
    );
  }

  if (variant === 'banner') {
    return (
      <div className="fb-view-state__banner" role="alert">
        <InfoCircleIcon aria-hidden size={16} />
        <span>Couldn&apos;t refresh. {describeLoadError(error)}</span>
        {retry}
      </div>
    );
  }

  return (
    <EmptyState
      action={retry}
      className="fb-view-state__error"
      description={describeLoadError(error)}
      icon={<InfoCircleIcon />}
      role="alert"
      title={`Couldn't load ${plural}`}
    />
  );
}

/** The thin bar at the view's top edge while new records load behind the old ones. */
export function ViewProgress({ active }: { active: boolean }) {
  return active ? <div aria-hidden className="fb-view-state__progress" /> : null;
}

/** Announces loading to screen readers while the view is busy. */
export function ViewBusy({ busy, plural }: { busy: boolean; plural: string }) {
  return (
    <span aria-live="polite" className="fb-view-state__live">
      {busy ? `Loading ${plural}…` : ''}
    </span>
  );
}

'use client';

import './unscheduled.css';

import { type MouseEvent, type PointerEvent, type ReactNode, type UIEvent, useState } from 'react';
import { createPortal } from 'react-dom';

import { Skeleton } from '../../../components/skeleton.js';
import CloseIcon from '../../../icons/icons/CloseIcon.js';
import MoreVerticalIcon from '../../../icons/icons/MoreVerticalIcon.js';
import { groupTrayRows, trayLabel } from './unscheduled.js';
import type { TrayDrag } from './useTrayDrag.js';

const SKELETON_ROWS = 5;
const LOAD_AHEAD = 120;

export type UnscheduledTrayProps<T extends { id: string }> = {
  /** Shrinks the tray to a 40px strip, so a drag out of it sees the whole grid. */
  collapsed?: boolean;
  /** Groups to list rows under, such as the timeline's bands; none lists rows flat. */
  groups?: { key: string; label?: ReactNode; name?: string }[];
  groupOf?: (row: T) => string;
  hasMore: boolean;
  loading: boolean;
  onClose: () => void;
  onLoadMore: () => void;
  onOpen: (row: T, event: MouseEvent) => void;
  /** Starts a drag from a row; left out when the person can't schedule records. */
  onPress?: (row: T, pointer: PointerEvent) => void;
  renderAside?: (row: T) => ReactNode;
  rows: T[];
  title: string;
  titleOf: (row: T) => string;
};

/**
 * The Unscheduled tray: a 280px column beside a calendar or timeline listing records with no date.
 * Each row opens its record on click or Enter, and drags onto the grid when `onPress` is given.
 * Grouped rows show five per group, then "Show N more". It loads more as it scrolls to the end.
 */
export function UnscheduledTray<T extends { id: string }>({
  collapsed = false,
  groupOf,
  groups,
  hasMore,
  loading,
  onClose,
  onLoadMore,
  onOpen,
  onPress,
  renderAside,
  rows,
  title,
  titleOf,
}: UnscheduledTrayProps<T>) {
  const [open, setOpen] = useState<string[]>([]);
  const sections =
    groups && groupOf
      ? groupTrayRows({
          groupOf,
          groups: groups.map((group) => ({ key: group.key, label: group.name ?? group.key })),
          open,
          rows,
        })
      : [{ hidden: 0, key: '', label: '', rows }];

  const scrolled = (event: UIEvent<HTMLDivElement>) => {
    const box = event.currentTarget;
    if (box.scrollTop + box.clientHeight >= box.scrollHeight - LOAD_AHEAD) onLoadMore();
  };

  const row = (item: T) => (
    <li key={item.id}>
      <button
        className={`frog-tray__row fb-slide-right-1${onPress ? ' frog-tray__row--draggable' : ''}`}
        onClick={(event) => onOpen(item, event)}
        onPointerDown={onPress ? (pointer) => onPress(item, pointer) : undefined}
        type="button"
      >
        {onPress ? <MoreVerticalIcon aria-hidden className="frog-tray__handle" size={14} /> : null}
        <span className="frog-tray__title">{titleOf(item)}</span>
        {renderAside ? <span className="frog-tray__aside">{renderAside(item)}</span> : null}
      </button>
    </li>
  );

  return (
    <aside
      aria-label={title}
      className={`frog-tray${collapsed ? ' frog-tray--collapsed' : ''}`}
      data-collapsed={collapsed || undefined}
    >
      <header className="frog-tray__header">
        <strong>{title}</strong>
        <button
          aria-label="Close"
          className="frog-tray__close fb-slide-up-1"
          onClick={onClose}
          type="button"
        >
          <CloseIcon size={16} />
        </button>
      </header>
      <div className="frog-tray__list" onScroll={scrolled}>
        {sections.map((section) =>
          section.key || groups ? (
            <section className="frog-tray__group" key={section.key}>
              <h3>{groups?.find((group) => group.key === section.key)?.label ?? section.label}</h3>
              <ul>{section.rows.map(row)}</ul>
              {section.hidden > 0 ? (
                <button
                  className="frog-tray__more fb-slide-right-1"
                  onClick={() => setOpen((current) => [...current, section.key])}
                  type="button"
                >
                  Show {section.hidden} more
                </button>
              ) : null}
            </section>
          ) : (
            <ul key="all">{section.rows.map(row)}</ul>
          ),
        )}
        {loading
          ? Array.from({ length: SKELETON_ROWS }, (_, index) => (
              <Skeleton className="frog-tray__skeleton" key={index} />
            ))
          : null}
        {!loading && !rows.length ? (
          <p className="frog-tray__empty">Everything has a date.</p>
        ) : null}
        {hasMore && !loading ? (
          <button className="frog-tray__more fb-slide-up-1" onClick={onLoadMore} type="button">
            Load more
          </button>
        ) : null}
      </div>
    </aside>
  );
}

/** The one-line pill that follows the pointer while a tray row is dragged. */
export function TrayDragPill({ drag }: { drag: TrayDrag }) {
  return createPortal(
    <div
      aria-hidden
      className="frog-tray__pill"
      style={{ transform: `translate(${drag.x + 12}px, ${drag.y + 8}px)` }}
    >
      {drag.title}
    </div>,
    document.body,
  );
}

/**
 * The header button that opens the tray: "Unscheduled (N)", shown only while N > 0 or it's open. A
 * phone header shows a tray icon and "(N)" instead, so the header stays one row.
 */
export function UnscheduledButton({
  count,
  onToggle,
  open,
}: {
  count?: number;
  onToggle: () => void;
  open: boolean;
}) {
  const label = trayLabel(count) ?? (open ? 'Unscheduled' : undefined);

  if (!label) return null;

  const word = 'Unscheduled';

  return (
    <button
      aria-label={label}
      aria-pressed={open}
      className="frog-tray-toggle fb-slide-up-1"
      onClick={onToggle}
      title={label}
      type="button"
    >
      <span className="frog-tray-toggle__word">{word}</span>
      {label.slice(word.length)}
    </button>
  );
}

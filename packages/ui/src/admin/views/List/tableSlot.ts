'use client';

import { type RefObject, useCallback, useLayoutEffect, useState } from 'react';

import { useRowsChange } from './useRowsChange.js';

/** Payload's list table, without the copy it draws under the pointer while a row is dragged. */
export const LIST_TABLE = '.table:not(.table--drag-preview)';

const ORDER = ['more', 'add', 'subtotal'] as const;

/** A row group FrogBot adds under Payload's rows; slots keep this order whatever mounts first. */
export type TableSlot = (typeof ORDER)[number];

function insert(table: HTMLTableElement, element: HTMLElement, slot: TableSlot) {
  const rank = ORDER.indexOf(slot);
  const next = Array.from(table.children).find((child) => {
    if (child.tagName !== 'TFOOT') return false;

    const other = (child as HTMLElement).dataset.tableSlot as TableSlot | undefined;

    return !other || ORDER.indexOf(other) > rank;
  });

  table.insertBefore(element, next ?? null);
}

/**
 * A `<tfoot>` of FrogBot's own inside one of Payload's server-rendered tables, placed after its
 * rows in slot order and before the list's real footer, for a portal to render into. It reads as
 * a row group, so it shares the table's columns and scroll without joining Payload's `<tbody>`.
 */
export function useTableSlot(
  table: HTMLTableElement | null,
  slot: TableSlot,
  className: string,
): HTMLTableSectionElement | null {
  const [element, setElement] = useState<HTMLTableSectionElement | null>(null);

  useLayoutEffect(() => {
    if (!table) {
      setElement(null);

      return;
    }

    const section = document.createElement('tfoot');

    section.className = `fb-table-slot ${className}`;
    section.dataset.tableSlot = slot;
    insert(table, section, slot);
    setElement(section);

    return () => section.remove();
  }, [className, slot, table]);

  return element;
}

/** The Payload table inside a container, followed as server refreshes swap it. */
export function useContainerTable(
  containerRef: RefObject<HTMLElement | null>,
): HTMLTableElement | null {
  const [table, setTable] = useState<HTMLTableElement | null>(null);

  useRowsChange(
    containerRef,
    useCallback(
      (container) => setTable(container.querySelector<HTMLTableElement>(`${LIST_TABLE} table`)),
      [],
    ),
  );

  return table;
}

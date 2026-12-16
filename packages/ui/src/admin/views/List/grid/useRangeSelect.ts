'use client';

import { type RefObject, useEffect } from 'react';

import { rowRecordId } from '../../panel/recordSteps.js';

const BOX = '.cell-_select input[type="checkbox"]';

type Anchor = { checked: boolean; order: string; row: HTMLTableRowElement };

const scopeOf = (element: Element) =>
  element.closest<HTMLElement>('.fb-list-group') ?? element.closest<HTMLElement>('table');

const rowsIn = (scope: HTMLElement) =>
  [...scope.querySelectorAll<HTMLTableRowElement>('tbody > tr')].filter(
    (row) => !row.closest('.table--drag-preview') && scopeOf(row) === scope,
  );

const order = (rows: HTMLTableRowElement[]) => rows.map((row) => rowRecordId(row) ?? '').join('\n');

const boxOf = (row: HTMLTableRowElement) => row.querySelector<HTMLInputElement>(BOX);

/**
 * Shift-click, or Shift+Space on a focused row checkbox, gives every row from the anchor to that row
 * the anchor's checked state, as Gmail and Finder do; rows outside the range keep theirs. A plain
 * click or Space toggles one row and moves the anchor there. The range runs in displayed order
 * within one group, skipping locked rows; outside Payload's grid, Up and Down move between row
 * checkboxes so Shift+Space can follow them. The anchor is dropped when its row goes, the rows change
 * (page, sort, filter, grouping), or its box no longer shows the state it set (clear, select all).
 */
export function useRangeSelect(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const container = ref.current;

    if (!container) return;

    let anchor: Anchor | undefined;
    let applying = false;
    let swallowKeyClick: HTMLInputElement | undefined;

    const ownBox = (target: EventTarget | null) =>
      target instanceof HTMLInputElement && target.matches(BOX) && container.contains(target)
        ? target
        : undefined;

    const setAnchor = (box: HTMLInputElement, checked: boolean) => {
      const row = box.closest<HTMLTableRowElement>('tbody > tr');
      const scope = row && scopeOf(row);

      anchor = row && scope ? { checked, order: order(rowsIn(scope)), row } : undefined;
    };

    const validAnchor = (scope: HTMLElement, rows: HTMLTableRowElement[]) => {
      if (!anchor || !anchor.row.isConnected || scopeOf(anchor.row) !== scope) return undefined;
      if (order(rows) !== anchor.order || boxOf(anchor.row)?.checked !== anchor.checked) {
        return undefined;
      }

      return anchor;
    };

    const toggle = (box: HTMLInputElement) => {
      applying = true;

      try {
        box.click();
      } finally {
        applying = false;
      }
    };

    const extend = (box: HTMLInputElement) => {
      const target = box.closest<HTMLTableRowElement>('tbody > tr');
      const scope = target && scopeOf(target);

      if (!target || !scope) return;

      const rows = rowsIn(scope);
      const from = validAnchor(scope, rows);

      if (!from) {
        toggle(box);
        setAnchor(box, box.checked);

        return;
      }

      const [start, end] = [rows.indexOf(from.row), rows.indexOf(target)].sort((a, b) => a - b);

      for (const row of rows.slice(start, end + 1)) {
        const other = boxOf(row);

        if (other && !other.disabled && other.checked !== from.checked) toggle(other);
      }
    };

    const moveFocus = (box: HTMLInputElement, step: 1 | -1, event: KeyboardEvent) => {
      const row = box.closest<HTMLTableRowElement>('tbody > tr');
      const scope = row && scopeOf(row);

      if (!row || !scope || row.closest('[role="grid"]')) return;

      const rows = rowsIn(scope);
      const boxes = rows
        .map(boxOf)
        .filter((other): other is HTMLInputElement => Boolean(other && !other.disabled));

      const next = boxes[boxes.indexOf(box) + step];

      if (!next) return;

      event.preventDefault();
      next.focus();
    };

    const onMouseDown = (event: MouseEvent) => {
      if (event.shiftKey && ownBox(event.target)) event.preventDefault();
    };

    const onClick = (event: MouseEvent) => {
      const box = ownBox(event.target);

      if (!box || applying) return;

      if (swallowKeyClick === box && event.detail === 0) {
        swallowKeyClick = undefined;
        event.preventDefault();
        event.stopPropagation();

        return;
      }

      if (!event.shiftKey) {
        setAnchor(box, box.checked);

        return;
      }

      event.preventDefault();
      event.stopPropagation();

      setTimeout(() => {
        extend(box);
        box.focus({ preventScroll: true });
      });
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const box = ownBox(event.target);

      if (!box || event.altKey || event.ctrlKey || event.metaKey) return;

      if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !event.shiftKey) {
        moveFocus(box, event.key === 'ArrowDown' ? 1 : -1, event);

        return;
      }

      if (event.key !== ' ' || !event.shiftKey || event.repeat) return;

      event.preventDefault();
      event.stopPropagation();
      swallowKeyClick = box;
      extend(box);
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === ' ' && swallowKeyClick) {
        setTimeout(() => {
          swallowKeyClick = undefined;
        });
      }
    };

    container.addEventListener('mousedown', onMouseDown, true);
    container.addEventListener('click', onClick, true);
    container.addEventListener('keydown', onKeyDown, true);
    container.addEventListener('keyup', onKeyUp, true);

    return () => {
      container.removeEventListener('mousedown', onMouseDown, true);
      container.removeEventListener('click', onClick, true);
      container.removeEventListener('keydown', onKeyDown, true);
      container.removeEventListener('keyup', onKeyUp, true);
    };
  }, [ref]);
}

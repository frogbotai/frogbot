'use client';

import { useLayoutEffect, useRef, useState } from 'react';

import { type ColumnWidths, columnWidthsCss, updateColumnWidths } from './grid.js';

/**
 * The columns' stylesheet. Its text always holds the current widths, except while a column is
 * dragged: new text makes the browser restyle the whole page, so a drag keeps the text it started
 * with and edits the rules, and the text catches up when it ends.
 */
export function ColumnWidthsStyle({
  dragging,
  grid,
  sticky,
  widths,
}: {
  dragging: boolean;
  grid: string;
  sticky: number;
  widths: ColumnWidths;
}) {
  const ref = useRef<HTMLStyleElement>(null);
  const columns = JSON.stringify(Object.keys(widths));
  const css = columnWidthsCss(widths, sticky, grid);
  const [text, setText] = useState({ columns, css });

  if (text.css !== css && (!dragging || text.columns !== columns)) setText({ columns, css });

  useLayoutEffect(() => {
    const element = ref.current;

    if (!element) return;
    if (updateColumnWidths(element.sheet, widths, sticky) && dragging) return;
    if (element.textContent !== css) element.textContent = css;
  }, [css, dragging, sticky, widths]);

  return <style ref={ref}>{text.css}</style>;
}

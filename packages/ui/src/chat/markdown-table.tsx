'use client';

import { type TableHTMLAttributes, useEffect, useRef } from 'react';

import { markOverflow } from './table-layout.js';

/** A chat table in a scroller whose edges fade while columns are hidden past them. */
export function MarkdownTable({ children, ...props }: TableHTMLAttributes<HTMLTableElement>) {
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = scroller.current;

    if (!element) return;

    const mark = () => markOverflow(element);
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(mark);

    observer?.observe(element);
    if (element.firstElementChild) observer?.observe(element.firstElementChild);
    element.addEventListener('scroll', mark, { passive: true });
    mark();

    return () => {
      observer?.disconnect();
      element.removeEventListener('scroll', mark);
    };
  }, []);

  return (
    <div className="fb-markdown__table-container" ref={scroller}>
      <table className="fb-markdown__table" {...props}>
        {children}
      </table>
    </div>
  );
}

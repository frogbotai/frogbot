'use client';

import type { CSSProperties, HTMLAttributes } from 'react';
import { useId, useLayoutEffect, useRef, useState } from 'react';

export type ReadMoreProps = HTMLAttributes<HTMLDivElement> & {
  /** Lines shown before "Show more". Default: the `--fb-read-more-lines` CSS variable, else 2. */
  lines?: number;
};

/** Long text cut to a few lines, with a toggle that appears only when the text is cut. */
export function ReadMore({ children, className, lines, style, ...props }: ReadMoreProps) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);

  useLayoutEffect(() => {
    const element = ref.current;

    if (!element || open) return;

    const measure = () => setCut(element.scrollHeight > element.clientHeight + 1);

    measure();

    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(measure);

    observer.observe(element);

    return () => observer.disconnect();
  }, [children, lines, open]);

  return (
    <div
      className={`fb-read-more${className ? ` ${className}` : ''}`}
      style={
        lines === undefined ? style : ({ ...style, '--fb-read-more-lines': lines } as CSSProperties)
      }
      {...props}
    >
      <div
        className={`fb-read-more__text${open ? '' : ' fb-read-more__text--clamped'}`}
        id={id}
        ref={ref}
      >
        {children}
      </div>
      {(cut || open) && (
        <button
          aria-controls={id}
          aria-expanded={open}
          className="fb-read-more__toggle fb-slide-right-1"
          onClick={() => setOpen(!open)}
          type="button"
        >
          {open ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  );
}

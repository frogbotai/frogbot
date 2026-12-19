'use client';

import './index.css';

import type { ReactNode } from 'react';

/** Props for {@link ReadOnlyValue}. */
export type ReadOnlyValueProps = { children?: ReactNode; className?: string };

/**
 * A read-only field's value: plain text in the disabled-input text colour, with no box, border or
 * indent, under the field's normal label. Every read-only field draws its value in it, plain fields
 * and kinds alike. A dash when there is nothing to show.
 */
export function ReadOnlyValue({ children, className }: ReadOnlyValueProps) {
  const empty =
    children === null || children === undefined || children === '' || children === false;

  return (
    <div className={['fb-read-only__value', className].filter(Boolean).join(' ')}>
      {empty ? '—' : children}
    </div>
  );
}

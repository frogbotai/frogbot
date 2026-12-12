'use client';

import { useEffect, useState } from 'react';

const SHOW_AFTER_MS = 150;

/** A polite "Loading…" status that shows only once a load takes longer than a moment. */
export function DriveLoading({
  className,
  label = 'Loading…',
}: {
  className: string;
  label?: string;
}) {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SHOW_AFTER_MS);

    return () => clearTimeout(timer);
  }, []);

  return (
    <p aria-busy="true" className={className} role="status">
      {shown ? label : null}
    </p>
  );
}

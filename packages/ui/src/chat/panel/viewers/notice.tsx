'use client';

import { type ReactNode, useEffect, useState } from 'react';

const counts = new Intl.NumberFormat('en-US');

export function formatCount(count: number): string {
  return counts.format(count);
}

/** The line under a viewer that says what it left out, or why it can't show the file. */
export function ViewerNotice({ children }: { children: ReactNode }) {
  return (
    <p className="fb-file-view__notice" role="note">
      {children}
    </p>
  );
}

/** The file's text, up to `limit` bytes, and whether it was cut there. */
export function useFileText(blob: Blob, limit = Infinity) {
  const [state, setState] = useState<{ blob: Blob; text: string; cut: boolean }>();

  useEffect(() => {
    let active = true;

    void blob
      .slice(0, Math.min(blob.size, limit))
      .text()
      .then((text) => {
        if (active) setState({ blob, text, cut: blob.size > limit });
      });

    return () => {
      active = false;
    };
  }, [blob, limit]);

  return state?.blob === blob ? state : undefined;
}

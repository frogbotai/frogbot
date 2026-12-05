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

/** What a viewer shows while it loads: nothing for 150 ms, so a fast open doesn't flicker, then a quiet line. */
export function ViewerLoading() {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setShown(true), 150);

    return () => clearTimeout(timer);
  }, []);

  return (
    <div aria-busy="true" aria-label="Loading" className="fb-file-view__loading" role="status">
      {shown ? (
        <>
          <span aria-hidden className="fb-file-view__spinner" />
          <span>Loading…</span>
        </>
      ) : null}
    </div>
  );
}

/** The notice for a file whose bytes couldn't be read. */
export function ViewerReadFailed() {
  return <ViewerNotice>This file couldn&apos;t be read.</ViewerNotice>;
}

/** The file's text, up to `limit` bytes, and whether it was cut there; `failed` when it couldn't be read. */
export function useFileText(blob: Blob, limit = Infinity) {
  const [state, setState] = useState<{ blob: Blob; text: string; cut: boolean; failed?: true }>();

  useEffect(() => {
    let active = true;

    blob
      .slice(0, Math.min(blob.size, limit))
      .text()
      .then(
        (text) => {
          if (active) setState({ blob, text, cut: blob.size > limit });
        },
        () => {
          if (active) setState({ blob, text: '', cut: false, failed: true });
        },
      );

    return () => {
      active = false;
    };
  }, [blob, limit]);

  return state?.blob === blob ? state : undefined;
}

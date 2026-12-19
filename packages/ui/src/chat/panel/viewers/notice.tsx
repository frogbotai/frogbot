'use client';

import { type ReactNode, useEffect, useState } from 'react';

import { Button } from '../../../components/button.js';
import { GlowSpinner } from '../../../components/glow-spinner.js';
import DownloadIcon from '../../../icons/icons/DownloadIcon.js';
import type { PanelFile } from '../file-viewers.js';

/** One mebibyte, the unit the built-in viewers' byte caps are set in. */
export const MIB = 1024 * 1024;

const counts = new Intl.NumberFormat('en-US');

export function formatCount(count: number): string {
  return counts.format(count);
}

/** A byte count as people read it: `512 bytes`, `96 KB`, `2 MB`, `41.6 MB`, in powers of 1,024. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${formatCount(bytes)} bytes`;

  const [size, unit] = bytes < MIB ? [bytes / 1024, 'KB'] : [bytes / MIB, 'MB'];
  const rounded = size >= 10 || Number.isInteger(size) ? Math.round(size) : size.toFixed(1);

  return `${rounded} ${unit}`;
}

/** Saves the panel's file under its own name. */
export function downloadFile(file: PanelFile) {
  const link = document.createElement('a');

  link.href = file.url;
  link.download = file.name;
  link.click();
}

/** The line under a viewer that says what it left out, or why it can't show the file. */
export function ViewerNotice({ action, children }: { action?: ReactNode; children: ReactNode }) {
  if (!action) {
    return (
      <p className="fb-file-view__notice" role="note">
        {children}
      </p>
    );
  }

  return (
    <div className="fb-file-view__notice fb-file-view__notice--action" role="note">
      <p>{children}</p>
      {action}
    </div>
  );
}

/** A Download button for a notice, for a file the panel won't show in full. */
export function ViewerDownload({ file }: { file: PanelFile }) {
  return (
    <Button onClick={() => downloadFile(file)} size="sm" type="button" variant="outline">
      <DownloadIcon aria-hidden size={16} />
      Download
    </Button>
  );
}

/** The notice for a file past a viewer's byte cap, which it won't load at all. */
export function ViewerTooLarge({ file, limit }: { file: PanelFile; limit: number }) {
  return (
    <ViewerNotice action={<ViewerDownload file={file} />}>
      This file is {formatBytes(file.blob.size)}, which is too large to preview here. The panel
      previews files up to {formatBytes(limit)}. Download it to open it.
    </ViewerNotice>
  );
}

/** What a viewer shows while it loads: nothing for 150 ms, so a fast open doesn't flicker, then a quiet line. */
export function ViewerLoading({ label = 'Loading…' }: { label?: string }) {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setShown(true), 150);

    return () => clearTimeout(timer);
  }, []);

  return (
    <div
      aria-busy="true"
      aria-label={label.replace(/…$/, '')}
      className="fb-file-view__loading"
      role="status"
    >
      {shown ? (
        <>
          <GlowSpinner size={16} />
          <span>{label}</span>
        </>
      ) : null}
    </div>
  );
}

/** The notice for a file whose bytes couldn't be read. */
export function ViewerReadFailed() {
  return <ViewerNotice>This file couldn&apos;t be read.</ViewerNotice>;
}

/**
 * How many of `bytes` to decode so the last UTF-8 character isn't split: the length, or the start
 * of a final sequence the cut left short.
 */
export function utf8Boundary(bytes: Uint8Array): number {
  const end = bytes.length;

  for (let back = 1; back <= Math.min(4, end); back += 1) {
    const byte = bytes[end - back];

    if ((byte & 0xc0) === 0x80) continue;

    const length = byte >= 0xf0 ? 4 : byte >= 0xe0 ? 3 : byte >= 0xc0 ? 2 : 1;

    return length > back ? end - back : end;
  }

  return end;
}

/**
 * The file's text as UTF-8, up to `limit` bytes, and whether it was cut there; `failed` when it
 * couldn't be read. A cut never splits a character, and a leading byte order mark is dropped.
 */
export function useFileText(blob: Blob, limit = Infinity) {
  const [state, setState] = useState<{ blob: Blob; text: string; cut: boolean; failed?: true }>();

  useEffect(() => {
    let active = true;
    const cut = blob.size > limit;

    Promise.resolve()
      .then(() => blob.slice(0, Math.min(blob.size, limit)).arrayBuffer())
      .then(
        (buffer) => {
          const bytes = new Uint8Array(buffer);
          const text = new TextDecoder().decode(
            cut ? bytes.subarray(0, utf8Boundary(bytes)) : bytes,
          );

          if (active) setState({ blob, text: text.replace(/^\uFEFF/, ''), cut });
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

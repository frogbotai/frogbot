'use client';

import { type ReactNode, useEffect, useState } from 'react';

import { Button } from '../../../components/button.js';
import { GlowSpinner } from '../../../components/glow-spinner.js';
import DownloadIcon from '../../../icons/icons/DownloadIcon.js';
import { downloadBlob } from '../../../lib/download-blob.js';
import { formatBytes } from '../../../lib/format-bytes.js';
import type { PanelFile } from '../file-viewers.js';
import type { OfficeZipError } from './office-zip.js';

/** One mebibyte, the unit the built-in viewers' byte caps are set in. */
export const MIB = 1024 * 1024;

const counts = new Intl.NumberFormat('en-US');

export function formatCount(count: number): string {
  return counts.format(count);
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

/** A notice for a file the panel can't show, or not in full, with a Download button. */
export function ViewerDownloadNotice({ children, file }: { children: ReactNode; file: PanelFile }) {
  return (
    <ViewerNotice
      action={
        <Button
          onClick={() => downloadBlob(file.blob, file.name)}
          size="sm"
          type="button"
          variant="outline"
        >
          <DownloadIcon aria-hidden size={16} />
          Download
        </Button>
      }
    >
      {children}
    </ViewerNotice>
  );
}

/** The notice for a file past a viewer's byte cap, which it won't load at all. */
export function ViewerTooLarge({ file, limit }: { file: PanelFile; limit: number }) {
  return (
    <ViewerDownloadNotice file={file}>
      This file is {formatBytes(file.blob.size)}, which is too large to preview here. The panel
      previews files up to {formatBytes(limit)}. Download it to open it.
    </ViewerDownloadNotice>
  );
}

/** What a viewer says when an Office file can't be read. */
export function officeMessage(reason: OfficeZipError['reason'], label: string): string {
  return reason === 'too-large'
    ? `This ${label} file is too large to preview. Download it to open it.`
    : `This ${label} file couldn't be read. Download it to open it.`;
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

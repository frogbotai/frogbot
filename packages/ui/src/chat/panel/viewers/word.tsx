'use client';

import { useMemo } from 'react';

import type { FileViewerProps } from '../file-viewers.js';
import { ViewerDownload, ViewerLoading, ViewerNotice, ViewerTooLarge } from './notice.js';
import { sanitizeOfficeHtml } from './office-html.js';
import { officeMessage } from './office-zip.js';
import { useOffice } from './use-office.js';

/**
 * A Word document as a page: mammoth converts it in the Office worker with a style map for
 * titles, quotes, captions, code and alignment, and the HTML is cut down to document markup
 * before it's shown, so nothing in the file can run or style the app.
 */
export default function WordViewer({ caps, file }: FileViewerProps) {
  const limit = caps.bytes ?? Infinity;
  const tooLarge = file.blob.size > limit;
  const result = useOffice({ blob: file.blob, kind: 'word', skip: tooLarge });
  const html = useMemo(
    () => (result && 'html' in result ? sanitizeOfficeHtml(result.html) : undefined),
    [result],
  );

  if (tooLarge) return <ViewerTooLarge file={file} limit={limit} />;

  if (result && 'error' in result) {
    return (
      <ViewerNotice action={<ViewerDownload file={file} />}>
        {officeMessage(result.error, 'Word')}
      </ViewerNotice>
    );
  }

  if (html === undefined) return <ViewerLoading label="Converting document…" />;

  if (html.trim() === '') return <ViewerNotice>This document is empty.</ViewerNotice>;

  return (
    <div className="fb-file-view__desk">
      <article
        aria-label={file.name}
        className="fb-file-view__document fb-file-view__word"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}

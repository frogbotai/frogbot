'use client';

import { useMemo } from 'react';

import type { FileViewerProps } from '../file-viewers.js';
import { formatCount, ViewerNotice } from './notice.js';
import { sanitizeOfficeHtml } from './office-html.js';
import { officeMessage } from './office-zip.js';
import { useOffice } from './use-office.js';

export default function WordViewer({ caps, file }: FileViewerProps) {
  const limit = caps.bytes ?? Infinity;
  const tooLarge = file.blob.size > limit;
  const result = useOffice({ blob: file.blob, kind: 'word', skip: tooLarge });
  const html = useMemo(
    () => (result && 'html' in result ? sanitizeOfficeHtml(result.html) : undefined),
    [result],
  );

  if (tooLarge) {
    return (
      <ViewerNotice>
        This file is over {formatCount(limit)} bytes, too large to preview. Download it to open it.
      </ViewerNotice>
    );
  }

  if (result && 'error' in result) {
    return <ViewerNotice>{officeMessage(result.error, 'Word')}</ViewerNotice>;
  }

  if (html === undefined) return null;

  if (html.trim() === '') return <ViewerNotice>This document is empty.</ViewerNotice>;

  return (
    <div
      className="fb-file-view__document fb-file-view__word"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

'use client';

import type { FileViewerProps } from '../file-viewers.js';
import { ViewerDownload, ViewerNotice } from './notice.js';
import { LEGACY_OFFICE_MESSAGE } from './zip-problem.js';

/**
 * Older `.doc`, `.xls` and `.ppt` files: the panel doesn't read them, as ChatGPT, Codex and Grok
 * don't, so it says how to preview one and offers Download. A password-protected one is caught by
 * the viewer's `problem` check first.
 */
export default function LegacyOfficeViewer({ file }: FileViewerProps) {
  return (
    <ViewerNotice action={<ViewerDownload file={file} />}>{LEGACY_OFFICE_MESSAGE}</ViewerNotice>
  );
}

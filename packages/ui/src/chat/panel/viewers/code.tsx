'use client';

import { formatBytes } from '../../../lib/format-bytes.js';
import { fileExtension } from '../../attachment-kind.js';
import { CodeBlock } from '../../code-block.js';
import type { FileViewerProps } from '../file-viewers.js';
import {
  useFileText,
  ViewerDownload,
  ViewerLoading,
  ViewerNotice,
  ViewerReadFailed,
} from './notice.js';

/** Files larger than this show as plain text, since highlighting them would stall the page. */
export const HIGHLIGHT_BYTES = 100_000;

export default function CodeViewer({ caps, file }: FileViewerProps) {
  const loaded = useFileText(file.blob, caps.bytes);

  if (!loaded) return <ViewerLoading />;

  if (loaded.failed) return <ViewerReadFailed />;

  const highlight = file.blob.size <= HIGHLIGHT_BYTES;

  return (
    <div className="fb-file-view__code">
      {highlight ? null : <ViewerNotice>Highlighting is off for files over 100 KB.</ViewerNotice>}
      <CodeBlock code={loaded.text} language={highlight ? fileExtension(file.name) : undefined} />
      {loaded.cut ? (
        <ViewerNotice action={<ViewerDownload file={file} />}>
          Showing the first {formatBytes(caps.bytes ?? 0)} of {formatBytes(file.blob.size)}.
        </ViewerNotice>
      ) : null}
    </div>
  );
}

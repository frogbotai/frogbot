'use client';

import { CodeBlock } from '../../code-block.js';
import { fileExtension, type FileViewerProps } from '../file-viewers.js';
import {
  formatCount,
  useFileText,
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
      <CodeBlock code={loaded.text} language={highlight ? fileExtension(file.name) : undefined} />
      {loaded.cut ? (
        <ViewerNotice>
          Showing the first {formatCount(caps.bytes ?? 0)} of {formatCount(file.blob.size)} bytes.
        </ViewerNotice>
      ) : highlight ? null : (
        <ViewerNotice>Highlighting is off for files over 100 KB.</ViewerNotice>
      )}
    </div>
  );
}

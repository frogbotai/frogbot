'use client';

import { formatBytes } from '../../../lib/format-bytes.js';
import { Markdown } from '../../markdown.js';
import type { FileViewerProps } from '../file-viewers.js';
import {
  useFileText,
  ViewerDownload,
  ViewerLoading,
  ViewerNotice,
  ViewerReadFailed,
} from './notice.js';

export default function MarkdownViewer({ caps, file }: FileViewerProps) {
  const loaded = useFileText(file.blob, caps.bytes);

  if (!loaded) return <ViewerLoading />;

  if (loaded.failed) return <ViewerReadFailed />;

  return (
    <div className="fb-file-view__document">
      <Markdown>{loaded.text}</Markdown>
      {loaded.cut ? (
        <ViewerNotice action={<ViewerDownload file={file} />}>
          Showing the first {formatBytes(caps.bytes ?? 0)} of {formatBytes(file.blob.size)}.
        </ViewerNotice>
      ) : null}
    </div>
  );
}

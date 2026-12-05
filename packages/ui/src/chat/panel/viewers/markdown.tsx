'use client';

import { Markdown } from '../../markdown.js';
import type { FileViewerProps } from '../file-viewers.js';
import {
  formatCount,
  useFileText,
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
        <ViewerNotice>
          Showing the first {formatCount(caps.bytes ?? 0)} of {formatCount(file.blob.size)} bytes.
        </ViewerNotice>
      ) : null}
    </div>
  );
}

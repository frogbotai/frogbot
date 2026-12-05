'use client';

import type { FileViewerProps } from '../file-viewers.js';

export default function MediaViewer({ file }: FileViewerProps) {
  if (file.mediaType.startsWith('audio/')) {
    return (
      <div className="fb-file-view__media">
        {/* eslint-disable-next-line jsx-a11y/media-has-caption -- a person's own file has no caption track to load */}
        <audio aria-label={file.name} controls src={file.url} />
      </div>
    );
  }

  return (
    <div className="fb-file-view__media">
      {/* eslint-disable-next-line jsx-a11y/media-has-caption -- a person's own file has no caption track to load */}
      <video aria-label={file.name} controls src={file.url} />
    </div>
  );
}

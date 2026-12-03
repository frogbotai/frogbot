'use client';

import { useState } from 'react';

import type { FileViewerProps } from '../file-viewers.js';
import { ViewerNotice } from './notice.js';

export default function ImageViewer({ file }: FileViewerProps) {
  const [failed, setFailed] = useState(false);

  if (failed) return <ViewerNotice>This image can&apos;t be shown.</ViewerNotice>;

  return (
    <div className="fb-file-view__image">
      <img alt={file.name} onError={() => setFailed(true)} src={file.url} />
    </div>
  );
}

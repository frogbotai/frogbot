'use client';

import { useState } from 'react';

import type { FileViewerProps } from '../file-viewers.js';
import { ViewerNotice } from './notice.js';

export default function ImageViewer({ file }: FileViewerProps) {
  const [failed, setFailed] = useState(false);
  const [actual, setActual] = useState(false);

  if (failed) return <ViewerNotice>This image can&apos;t be shown.</ViewerNotice>;

  return (
    <div className={`fb-file-view__image${actual ? ' fb-file-view__image--actual' : ''}`}>
      <button
        aria-label={`Show ${file.name} at actual size`}
        aria-pressed={actual}
        className="fb-file-view__zoom fb-slide-none"
        onClick={() => setActual(!actual)}
        type="button"
      >
        <img alt={file.name} onError={() => setFailed(true)} src={file.url} />
      </button>
    </div>
  );
}

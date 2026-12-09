'use client';

import { useState } from 'react';

import { Button } from '../../../components/button.js';
import type { FileViewerProps } from '../file-viewers.js';
import { formatCount, ViewerDownload, ViewerLoading, ViewerNotice } from './notice.js';

/**
 * An image, fitted to the panel. Fit and Actual size in its toolbar, or a click on the image,
 * switch to its pixel size, which scrolls both ways.
 */
export default function ImageViewer({ file }: FileViewerProps) {
  const [loaded, setLoaded] = useState<{ height: number; url: string; width: number }>();
  const [failed, setFailed] = useState<string>();
  const [actual, setActual] = useState(false);

  if (failed === file.url) {
    return (
      <ViewerNotice action={<ViewerDownload file={file} />}>
        This image can&apos;t be shown. Download it to open it.
      </ViewerNotice>
    );
  }

  const size = loaded?.url === file.url ? loaded : undefined;

  return (
    <div className="fb-file-view--image">
      <div aria-label="Image" className="fb-file-view__toolbar" role="toolbar">
        <span className="fb-file-view__toolbar-status">
          {size ? `${formatCount(size.width)} × ${formatCount(size.height)}` : null}
        </span>
        <div className="fb-file-view__toolbar-group">
          <Button
            aria-pressed={!actual}
            className="fb-file-view__tool"
            onClick={() => setActual(false)}
            size="sm"
            type="button"
            variant="ghost"
          >
            Fit
          </Button>
          <Button
            aria-pressed={actual}
            className="fb-file-view__tool"
            onClick={() => setActual(true)}
            size="sm"
            type="button"
            variant="ghost"
          >
            Actual size
          </Button>
        </div>
      </div>
      <div className={`fb-file-view__image${actual ? ' fb-file-view__image--actual' : ''}`}>
        {size ? null : (
          <div className="fb-file-view__image-loading">
            <ViewerLoading />
          </div>
        )}
        <button
          aria-label={`Show ${file.name} at actual size`}
          aria-pressed={actual}
          className="fb-file-view__zoom fb-slide-none"
          onClick={() => setActual(!actual)}
          type="button"
        >
          <img
            alt={file.name}
            data-loading={size ? undefined : ''}
            onError={() => setFailed(file.url)}
            onLoad={(event) =>
              setLoaded({
                height: event.currentTarget.naturalHeight,
                url: file.url,
                width: event.currentTarget.naturalWidth,
              })
            }
            src={file.url}
            style={actual && size ? { height: size.height, width: size.width } : undefined}
          />
        </button>
      </div>
    </div>
  );
}

import { formatBytes } from '@frogbotai/ui/shared';
import { type CSSProperties, useState } from 'react';

import { isSlideColor } from '../slideBackground.js';
import type { DriveEntry } from '../types.js';
import { fileKind, formatDate } from './format.js';
import { EntryIcon } from './icons.js';

function coverColor(background: string | undefined): CSSProperties | undefined {
  if (!background || !isSlideColor(background)) return undefined;

  return { '--fb-drive-cover': background } as CSSProperties;
}

/** A text-only preview of an artifact's cover, or an image supplied by the file store. */
export function TilePreview({ entry }: { entry: DriveEntry }) {
  const [broken, setBroken] = useState<string>();
  const preview = entry.preview;

  if (
    entry.kind === 'file' &&
    entry.mimeType?.startsWith('image/') &&
    entry.url &&
    broken !== entry.url
  ) {
    const url = entry.url;

    return (
      <img
        alt=""
        className="fb-drive__thumb-img"
        loading="lazy"
        onError={() => setBroken(url)}
        src={url}
      />
    );
  }

  if (preview?.kind === 'slides') {
    return (
      <div
        className="fb-drive__thumb fb-drive__thumb--slides"
        style={coverColor(preview.background)}
      >
        <span className="fb-drive__slide-headline">{preview.headline || entry.name}</span>
      </div>
    );
  }

  if (preview?.kind === 'document') {
    return (
      <div className="fb-drive__thumb fb-drive__thumb--doc">
        <div className="fb-drive__doc-sheet">
          <span className="fb-drive__doc-title">{entry.name}</span>
          {preview.snippet ? (
            <p className="fb-drive__doc-snippet">{preview.snippet}</p>
          ) : (
            <div aria-hidden className="fb-drive__doc-lines">
              <span />
              <span />
              <span />
            </div>
          )}
        </div>
      </div>
    );
  }

  if (preview?.kind === 'page') {
    return (
      <div className="fb-drive__thumb fb-drive__thumb--page">
        <div className="fb-drive__page-frame">
          <span className="fb-drive__page-title">{preview.title || entry.name}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="fb-drive__thumb fb-drive__thumb--icon">
      <EntryIcon entry={entry} />
    </div>
  );
}

/** Kind and size sit below the preview so the thumbnail and the item actions stay legible. */
export function TileMeta({ entry }: { entry: DriveEntry }) {
  const slides = entry.preview?.kind === 'slides' ? entry.preview.slideCount : undefined;

  return (
    <div className="fb-drive__tile-meta">
      <span>
        {slides !== undefined ? `${slides} ${slides === 1 ? 'slide' : 'slides'}` : fileKind(entry)}
      </span>
      {entry.kind === 'file' && entry.filesize != null ? (
        <span className="fb-drive__tile-size">
          {typeof entry.filesize === 'number' ? formatBytes(entry.filesize) : ''}
        </span>
      ) : null}
      <span>{formatDate(entry.deletedAt ?? entry.updatedAt)}</span>
    </div>
  );
}

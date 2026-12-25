'use client';

import { DocumentIcon } from '@payloadcms/ui';
import { type ReactNode, useState } from 'react';

import type { RecordResult } from './searchRecords.js';

export type RecordRowProps = {
  /** The collection's icon, shown when a record has no image or its image fails to load. */
  icon?: ReactNode;
  record: RecordResult;
  /** Whether the collection has record images, so every row keeps the image square. */
  withThumbnail: boolean;
};

/** A record result: its title, its `useAsSubtitle` line under it, and its image beside both. */
export function RecordRow({ icon, record, withThumbnail }: RecordRowProps) {
  const [failedURL, setFailedURL] = useState<string>();
  const src = record.thumbnailURL !== failedURL ? record.thumbnailURL : undefined;

  if (!withThumbnail && !record.subtitle) return record.title;

  return (
    <span className="fb-record-row">
      {withThumbnail && (
        <span aria-hidden="true" className="fb-record-row__thumbnail">
          {src ? (
            <img alt="" loading="lazy" src={src} onError={() => setFailedURL(src)} />
          ) : (
            (icon ?? <DocumentIcon />)
          )}
        </span>
      )}
      <span className="fb-record-row__text">
        <span className="fb-record-row__title">{record.title}</span>
        {record.subtitle && (
          <>
            {' '}
            <span className="fb-record-row__subtitle" title={record.subtitle}>
              {record.subtitle}
            </span>
          </>
        )}
      </span>
    </span>
  );
}

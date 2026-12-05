'use client';

import type { HTMLAttributes } from 'react';

import CheckmarkCircleIcon from '../icons/icons/CheckmarkCircleIcon.js';
import CloseIcon from '../icons/icons/CloseIcon.js';

/** One upload: its name, how far it got, and how it ended. */
export type UploadProgressItem = {
  key: string;
  name: string;
  /** Bytes sent so far. */
  loaded: number;
  /** Bytes in all. */
  total: number;
  status: 'uploading' | 'done' | 'failed';
  /** Why it failed, when it did. */
  error?: string;
};

export type UploadProgressProps = Omit<HTMLAttributes<HTMLDivElement>, 'title'> & {
  uploads: readonly UploadProgressItem[];
  /** Hides the panel. Shown once nothing is uploading. */
  onDismiss?: () => void;
};

function percent({ loaded, total, status }: UploadProgressItem): number {
  if (status === 'done') return 100;

  return total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
}

function heading(uploads: readonly UploadProgressItem[]): string {
  const uploading = uploads.filter(({ status }) => status === 'uploading').length;
  const failed = uploads.filter(({ status }) => status === 'failed').length;

  if (uploading > 0) return `Uploading ${uploading} ${uploading === 1 ? 'item' : 'items'}`;

  if (failed > 0) return `${failed} ${failed === 1 ? 'upload' : 'uploads'} failed`;

  return `${uploads.length} ${uploads.length === 1 ? 'upload' : 'uploads'} complete`;
}

/** A small panel listing uploads with a bar each, such as files dropped into a folder. */
export function UploadProgress({ className, onDismiss, uploads, ...props }: UploadProgressProps) {
  if (uploads.length === 0) return null;

  const busy = uploads.some(({ status }) => status === 'uploading');

  return (
    <div className={`fb-upload-progress${className ? ` ${className}` : ''}`} {...props}>
      <div className="fb-upload-progress__header">
        <span aria-live="polite" className="fb-upload-progress__title" role="status">
          {heading(uploads)}
        </span>
        {onDismiss && !busy ? (
          <button
            aria-label="Close uploads"
            className="fb-upload-progress__close fb-slide-up-1"
            onClick={onDismiss}
            type="button"
          >
            <CloseIcon aria-hidden />
          </button>
        ) : null}
      </div>
      <ul className="fb-upload-progress__list">
        {uploads.map((upload) => (
          <li
            className={`fb-upload-progress__item fb-upload-progress__item--${upload.status}`}
            key={upload.key}
          >
            <div className="fb-upload-progress__row">
              <span className="fb-upload-progress__name" title={upload.name}>
                {upload.name}
              </span>
              {upload.status === 'done' ? (
                <CheckmarkCircleIcon aria-label="Uploaded" className="fb-upload-progress__done" />
              ) : (
                <span className="fb-upload-progress__value">
                  {upload.status === 'failed' ? 'Failed' : `${percent(upload)}%`}
                </span>
              )}
            </div>
            {upload.status === 'failed' && upload.error ? (
              <span className="fb-upload-progress__error">{upload.error}</span>
            ) : (
              <div
                aria-label={`${upload.name} uploaded`}
                aria-valuemax={100}
                aria-valuemin={0}
                aria-valuenow={percent(upload)}
                className="fb-upload-progress__track"
                role="progressbar"
              >
                <div className="fb-upload-progress__bar" style={{ width: `${percent(upload)}%` }} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

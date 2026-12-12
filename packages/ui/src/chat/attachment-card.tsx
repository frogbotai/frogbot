'use client';

import { type ReactNode, useId } from 'react';

import { Tooltip } from '../components/tooltip.js';
import CloseIcon from '../icons/icons/CloseIcon.js';
import FileIcon from '../icons/icons/FileIcon.js';
import InfoCircleIcon from '../icons/icons/InfoCircleIcon.js';
import LoadingIcon from '../icons/icons/LoadingIcon.js';
import RefreshIcon from '../icons/icons/RefreshIcon.js';

export type AttachmentCardState =
  'uploading' | 'loading' | 'ready' | 'text' | 'refused' | 'failed' | 'too-large' | 'unavailable';

export type AttachmentCardProps = {
  name: string;
  state: AttachmentCardState;
  typeLabel?: string;
  preview?: ReactNode;
  text?: string;
  size?: number;
  reason?: string;
  /** Download link fallback when the card cannot open in the side panel. */
  href?: string;
  download?: string;
  /** Opens the attachment, as in the chat's side panel; without it, the card doesn't open. */
  onOpen?: () => void;
  onRemove?: () => void;
  onRetry?: () => void;
};

const LARGE_FILE_BYTES = 10_000_000;

const PREVIEW_CHARACTERS = 500;

const STATE_WORDS: Record<AttachmentCardState, string> = {
  uploading: 'uploading',
  loading: 'loading',
  ready: 'ready',
  text: 'ready',
  refused: "won't be sent",
  failed: 'upload failed',
  'too-large': 'too large to upload',
  unavailable: 'unavailable',
};

const PROBLEMS: Partial<Record<AttachmentCardState, { heading: string; reason: string }>> = {
  refused: { heading: "Won't be sent.", reason: "This file type isn't supported." },
  failed: { heading: 'Upload failed.', reason: 'Check your connection and try again.' },
  'too-large': {
    heading: 'Too large to upload.',
    reason: 'This file is larger than this app allows.',
  },
};

function formatFileSize(bytes: number): string {
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

function largeFileHint(bytes: number): string {
  return `Large file (${formatFileSize(bytes)}). In long chats, older files may be left out to keep requests small.`;
}

function Spinner({ name }: { name: string }) {
  return (
    <LoadingIcon
      role="img"
      aria-label={`Uploading ${name}`}
      className="fb-attachment-card__spinner"
    />
  );
}

function UploadOverlay({ name }: { name: string }) {
  return (
    <span className="fb-attachment-card__overlay">
      <Spinner name={name} />
    </span>
  );
}

function TextPreview({
  name,
  onOpen,
  state,
  text,
}: {
  name: string;
  onOpen?: () => void;
  state: AttachmentCardState;
  text?: string;
}) {
  const snippet = (
    <span className="fb-attachment-card__snippet">{text?.slice(0, PREVIEW_CHARACTERS)}</span>
  );

  if (state !== 'text' || text === undefined || !onOpen) {
    return (
      <div className="fb-attachment-card__body">
        {snippet}
        {state === 'uploading' && <UploadOverlay name={name} />}
      </div>
    );
  }

  return (
    <button
      type="button"
      aria-label={`Open ${name}`}
      className="fb-attachment-card__body fb-attachment-card__open fb-slide-up-1"
      onClick={onOpen}
    >
      {snippet}
    </button>
  );
}

function LoadingPreview() {
  return (
    <div className="fb-attachment-card__body fb-attachment-card__skeleton" aria-hidden="true">
      <span className="fb-attachment-card__skeleton-block" />
      <span className="fb-attachment-card__skeleton-line" />
      <span className="fb-attachment-card__skeleton-line fb-attachment-card__skeleton-line--short" />
    </div>
  );
}

function UnavailablePreview({ name }: { name: string }) {
  return (
    <div className="fb-attachment-card__body fb-attachment-card__unavailable">
      <FileIcon aria-hidden="true" className="fb-attachment-card__unavailable-icon" />
      <span className="fb-attachment-card__name">{name}</span>
      <span className="fb-attachment-card__unavailable-label">Unavailable</span>
    </div>
  );
}

function MediaPreview({
  download,
  href,
  name,
  onOpen,
  preview,
  state,
}: {
  download?: string;
  href?: string;
  name: string;
  onOpen?: () => void;
  preview?: ReactNode;
  state: AttachmentCardState;
}) {
  const uploading = state === 'uploading';
  const open = onOpen && !uploading;

  if (preview) {
    const body = (
      <span className="fb-attachment-card__frame">
        {preview}
        {uploading && <UploadOverlay name={name} />}
      </span>
    );

    return open ? (
      <button
        type="button"
        aria-label={`Open ${name}`}
        className="fb-attachment-card__preview fb-attachment-card__open fb-slide-up-1"
        onClick={onOpen}
      >
        {body}
      </button>
    ) : (
      <div className="fb-attachment-card__preview">{body}</div>
    );
  }

  const body = (
    <>
      {uploading ? <Spinner name={name} /> : <FileIcon className="fb-attachment-card__file-icon" />}
      <span className="fb-attachment-card__name">{name}</span>
    </>
  );

  if (open) {
    return (
      <button
        type="button"
        aria-label={`Open ${name}`}
        className="fb-attachment-card__body fb-attachment-card__file fb-attachment-card__open fb-slide-up-1"
        onClick={onOpen}
      >
        {body}
      </button>
    );
  }

  if (href && !uploading) {
    return (
      <a
        href={href}
        download={download}
        aria-label={name}
        className="fb-attachment-card__body fb-attachment-card__file fb-attachment-card__open fb-slide-up-1"
      >
        {body}
      </a>
    );
  }

  return <div className="fb-attachment-card__body fb-attachment-card__file">{body}</div>;
}

function LargeFileTag({ hint }: { hint: string }) {
  return (
    <Tooltip label={hint}>
      <span className="fb-attachment-card__hint">Large file</span>
    </Tooltip>
  );
}

export function isLargeFile(size?: number): size is number {
  return size !== undefined && size > LARGE_FILE_BYTES;
}

export function LargeFileHint({ size }: { size: number }) {
  const hint = largeFileHint(size);

  return (
    <>
      <LargeFileTag hint={hint} />
      <span className="fb-attachment-card__sr-only">{hint}</span>
    </>
  );
}

export function AttachmentCard({
  download,
  href,
  name,
  state,
  typeLabel,
  preview,
  text,
  size,
  reason,
  onOpen,
  onRemove,
  onRetry,
}: AttachmentCardProps) {
  const id = useId();
  const headingId = `${id}-heading`;
  const reasonId = `${id}-reason`;
  const hintId = `${id}-hint`;

  const problem = PROBLEMS[state];
  const quiet = state === 'loading' || state === 'unavailable';
  const large = !problem && !quiet && isLargeFile(size);
  const hint = large ? largeFileHint(size) : undefined;
  const hasText = Boolean(text?.trim());

  const label = [name, typeLabel, STATE_WORDS[state]].filter(Boolean).join(', ');
  const describedBy = problem ? `${headingId} ${reasonId}` : hint ? hintId : undefined;

  const classes = [
    'fb-attachment-card',
    `fb-attachment-card--${state}`,
    hint ? 'fb-attachment-card--large' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      role="group"
      aria-label={label}
      aria-describedby={describedBy}
      aria-busy={state === 'uploading' || state === 'loading' || undefined}
      data-testid="attachment-card"
      data-state={state}
      className={classes}
    >
      {problem ? (
        <div className="fb-attachment-card__body fb-attachment-card__problem">
          <span className="fb-attachment-card__name">{name}</span>
          <span className="fb-attachment-card__status">
            <InfoCircleIcon className="fb-attachment-card__icon" />
            <span id={headingId}>{problem.heading}</span>
          </span>
          <span id={reasonId} className="fb-attachment-card__reason">
            {reason ?? problem.reason}
          </span>
          {state === 'failed' && onRetry && (
            <button
              type="button"
              aria-label={`Retry uploading ${name}`}
              onClick={onRetry}
              className="fb-attachment-card__retry fb-slide-up-1"
            >
              <RefreshIcon className="fb-attachment-card__retry-icon" />
              Retry
            </button>
          )}
        </div>
      ) : state === 'loading' ? (
        <LoadingPreview />
      ) : state === 'unavailable' ? (
        <UnavailablePreview name={name} />
      ) : (state === 'text' || text !== undefined) && hasText ? (
        <TextPreview name={name} onOpen={onOpen} state={state} text={text} />
      ) : (
        <MediaPreview
          download={download}
          href={href}
          name={name}
          onOpen={onOpen}
          preview={preview}
          state={state}
        />
      )}
      {(typeLabel || hint) && (
        <div className="fb-attachment-card__tags">
          {typeLabel && <span className="fb-attachment-card__tag">{typeLabel}</span>}
          {hint && <LargeFileTag hint={hint} />}
        </div>
      )}
      {hint && (
        <span id={hintId} className="fb-attachment-card__sr-only">
          {hint}
        </span>
      )}
      {onRemove && (
        <button
          type="button"
          aria-label={`Remove ${name}`}
          onMouseDown={(event) => event.preventDefault()}
          onClick={onRemove}
          className="fb-attachment-card__remove fb-slide-up-1"
        >
          <CloseIcon className="fb-attachment-card__remove-icon" />
        </button>
      )}
    </div>
  );
}

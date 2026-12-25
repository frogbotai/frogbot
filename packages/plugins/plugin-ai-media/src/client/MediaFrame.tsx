'use client';

import { Button } from '@frogbotai/ui';
import { toast } from '@frogbotai/ui/admin';
import { ToolActionsContext } from '@frogbotai/ui/chat/tools';
import { type CSSProperties, type ReactNode, use, useEffect, useState } from 'react';

import type { GenerateImageInput, MediaFile } from '../types.js';
import { fileBlob, useLookup } from './lookup.js';
import { useProgress } from './progress.js';

export type Input = Partial<GenerateImageInput>;

const COPIED_MS = 2000;

export function ratioOf(input: Input): string | undefined {
  return input.aspectRatio ?? input.size;
}

export function aspectOf(input: Input, file?: MediaFile): number {
  if (file?.width && file.height) return file.width / file.height;

  const [width, height] = (ratioOf(input)?.replace('x', ':') ?? '1:1').split(':').map(Number);

  return width > 0 && height > 0 ? width / height : 1;
}

export function frameStyle(aspect: number): CSSProperties {
  const maxWidth = aspect < 1.01 ? '25rem' : aspect <= 2 ? '30rem' : '100%';

  return { aspectRatio: String(aspect), maxWidth };
}

export function Placeholder({
  children,
  expectedMs,
  input,
  label,
  startedAt,
}: {
  children?: ReactNode;
  expectedMs?: number;
  input: Input;
  label: string;
  startedAt: number;
}) {
  const progress = useProgress(startedAt, expectedMs);

  return (
    <div
      aria-busy
      aria-label={label}
      className="fb-media-card__frame fb-media-card__frame--pending"
      role="img"
      style={frameStyle(aspectOf(input))}
    >
      <span aria-hidden className="fb-media-card__status">
        {label}
      </span>
      {children}
      <span
        aria-label="Progress"
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={progress}
        className="fb-media-card__bar"
        role="progressbar"
      >
        <span className="fb-media-card__bar-fill" style={{ width: `${progress}%` }} />
      </span>
    </div>
  );
}

export function Failure({
  error,
  input,
  kind = 'image',
  retry = true,
  title,
}: {
  error?: string;
  input: Input;
  kind?: 'image' | 'video';
  retry?: boolean;
  title: string;
}) {
  const actions = use(ToolActionsContext);
  const ask = actions?.isReadonly || !retry ? undefined : actions?.ask;

  return (
    <div
      className="fb-media-card__frame fb-media-card__frame--failed"
      role="alert"
      style={frameStyle(aspectOf(input))}
    >
      <strong className="fb-media-card__failure">{title}</strong>
      {error ? <p className="fb-media-card__error">{error}</p> : null}
      {ask ? (
        <Button
          size="sm"
          variant="outline"
          onClick={() => ask(`Try generating that ${kind} again.`)}
        >
          Try again
        </Button>
      ) : null}
    </div>
  );
}

export function failureTitle(
  kind: 'Image' | 'Video',
  error: string | undefined,
  stopped: boolean,
): string {
  if (stopped) return `${kind} generation stopped`;

  return /timed?[\s-]?out|timeout/i.test(error ?? '')
    ? `${kind} generation timed out`
    : `${kind} generation failed`;
}

export function Caption({
  file,
  kind = 'image',
  prompt,
}: {
  file?: MediaFile;
  kind?: 'image' | 'video';
  prompt?: string;
}) {
  const lookup = useLookup();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);

    return () => clearTimeout(timer);
  }, [copied]);

  if (!prompt && !file) return null;

  const copy = () => {
    if (!prompt) return;

    Promise.resolve()
      .then(() => navigator.clipboard.writeText(prompt))
      .then(
        () => setCopied(true),
        () => toast.error('Failed to copy prompt'),
      );
  };

  const download = () => {
    if (!file) return;

    fileBlob(lookup, file).then(
      (blob) => {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');

        link.href = url;
        link.download = file.filename;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 0);
      },
      () => toast.error(`Could not download ${kind}`),
    );
  };

  return (
    <div className="fb-media-card__caption">
      {prompt ? (
        <p className="fb-media-card__prompt" dir="auto">
          {prompt}
        </p>
      ) : null}
      {file ? (
        <div className="fb-media-card__actions">
          {prompt ? (
            <Button size="sm" variant="outline" onClick={copy}>
              {copied ? 'Copied' : 'Copy prompt'}
            </Button>
          ) : null}
          <Button size="sm" variant="outline" onClick={download}>
            Download
          </Button>
        </div>
      ) : null}
    </div>
  );
}

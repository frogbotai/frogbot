'use client';

import { useEffect, useState } from 'react';

import type { FileViewerProps } from '../file-viewers.js';
import { formatCount, ViewerNotice } from './notice.js';
import { officeMessage } from './office-zip.js';
import { readPresentation } from './pptx-read.js';
import { useOffice } from './use-office.js';

type Shown = { number: number; paragraphs: string[]; images: string[] };

type Deck = { slides: Shown[]; total: number } | { error: string };

function show(files: Record<string, Uint8Array>, limit: number): Deck {
  try {
    const { slides, total } = readPresentation(files, limit);

    return {
      total,
      slides: slides.map(({ images, number, paragraphs }): Shown => ({
        number,
        paragraphs,
        images: images.map(({ data, type }) => URL.createObjectURL(new Blob([data], { type }))),
      })),
    };
  } catch {
    return { error: officeMessage('invalid', 'PowerPoint') };
  }
}

export default function PowerPointViewer({ caps, file }: FileViewerProps) {
  const limit = caps.pages ?? 100;
  const byteLimit = caps.bytes ?? Infinity;
  const tooLarge = file.blob.size > byteLimit;
  const result = useOffice({ blob: file.blob, kind: 'powerpoint', skip: tooLarge });
  const [shown, setShown] = useState<{ from: typeof result; view: Deck }>();

  useEffect(() => {
    if (!result || !('files' in result)) return;

    const view = show(result.files, limit);

    setShown({ from: result, view });

    return () => {
      if ('slides' in view) {
        view.slides.forEach(({ images }) => images.forEach((url) => URL.revokeObjectURL(url)));
      }
    };
  }, [limit, result]);

  const current =
    result && 'error' in result
      ? { error: officeMessage(result.error, 'PowerPoint') }
      : shown?.from === result
        ? shown?.view
        : undefined;

  if (tooLarge) {
    return (
      <ViewerNotice>
        This file is over {formatCount(byteLimit)} bytes, too large to preview. Download it to open
        it.
      </ViewerNotice>
    );
  }

  if (current && 'error' in current) return <ViewerNotice>{current.error}</ViewerNotice>;

  if (!current) return null;

  if (current.slides.length === 0) {
    return <ViewerNotice>This presentation has no slides.</ViewerNotice>;
  }

  const { total } = current;

  return (
    <div className="fb-file-view__pages">
      {current.slides.map((slide) => (
        <section
          aria-label={`Slide ${slide.number}`}
          className="fb-file-view__page fb-file-view__slide"
          key={slide.number}
        >
          <span className="fb-file-view__slide-number">{slide.number}</span>
          {slide.paragraphs.map((text, index) =>
            index === 0 ? <h3 key={index}>{text}</h3> : <p key={index}>{text}</p>,
          )}
          {slide.images.map((url, index) => (
            <img alt={`Slide ${slide.number}, figure ${index + 1}`} key={url} src={url} />
          ))}
        </section>
      ))}
      {total > current.slides.length ? (
        <ViewerNotice>
          Showing the first {formatCount(current.slides.length)} of {formatCount(total)} slides.
        </ViewerNotice>
      ) : null}
    </div>
  );
}

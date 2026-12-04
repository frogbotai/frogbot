'use client';

import { useEffect, useState } from 'react';

import type { FileViewerProps } from '../file-viewers.js';
import { formatCount, ViewerNotice } from './notice.js';
import { officeError } from './office-zip.js';
import { readPresentation } from './pptx-read.js';

type Shown = { number: number; paragraphs: string[]; images: string[] };

type Loaded = { blob: Blob; slides?: Shown[]; total?: number; error?: string };

export default function PowerPointViewer({ caps, file }: FileViewerProps) {
  const [state, setState] = useState<Loaded>();
  const limit = caps.pages ?? 100;
  const byteLimit = caps.bytes ?? Infinity;
  const tooLarge = file.blob.size > byteLimit;

  useEffect(() => {
    if (tooLarge) return;

    const { blob } = file;
    const urls: string[] = [];
    let active = true;

    void blob.arrayBuffer().then((buffer) => {
      if (!active) return;

      try {
        const { slides, total } = readPresentation(new Uint8Array(buffer), limit);

        setState({
          blob,
          total,
          slides: slides.map(({ images, number, paragraphs }) => ({
            number,
            paragraphs,
            images: images.map(({ data, type }) => {
              const url = URL.createObjectURL(new Blob([data], { type }));

              urls.push(url);

              return url;
            }),
          })),
        });
      } catch (error) {
        setState({ blob, error: officeError(error, 'PowerPoint') });
      }
    });

    return () => {
      active = false;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [file, limit, tooLarge]);

  if (tooLarge) {
    return (
      <ViewerNotice>
        This file is over {formatCount(byteLimit)} bytes, too large to preview. Download it to open
        it.
      </ViewerNotice>
    );
  }

  const current = state?.blob === file.blob ? state : undefined;

  if (current?.error) return <ViewerNotice>{current.error}</ViewerNotice>;

  if (!current?.slides) return null;

  if (current.slides.length === 0) {
    return <ViewerNotice>This presentation has no slides.</ViewerNotice>;
  }

  const total = current.total ?? current.slides.length;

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

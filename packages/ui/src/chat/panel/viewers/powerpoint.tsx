'use client';

import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import { Button } from '../../../components/button.js';
import ChevronLeftIcon from '../../../icons/icons/ChevronLeftIcon.js';
import ChevronRightIcon from '../../../icons/icons/ChevronRightIcon.js';
import type { FileViewerProps } from '../file-viewers.js';
import {
  formatCount,
  officeMessage,
  ViewerDownloadNotice,
  ViewerLoading,
  ViewerNotice,
  ViewerTooLarge,
} from './notice.js';
import { type DeferredEntry, inflateEntry } from './office-zip.js';
import type { Deck, Slide } from './pptx-model.js';
import { imageType } from './pptx-parts.js';
import { readDeck, readSlide, slideImages } from './pptx-read.js';
import { SlideCanvas, type SlideMedia } from './pptx-slide.js';
import { useOffice } from './use-office.js';

function useMedia(entries: Record<string, DeferredEntry> | undefined) {
  const urls = useRef(new Map<string, string>());
  const [, setVersion] = useState(0);

  useEffect(() => {
    const made = urls.current;

    return () => {
      made.forEach((url) => URL.revokeObjectURL(url));
      made.clear();
    };
  }, [entries]);

  const ensure = (paths: readonly string[]) => {
    let added = false;

    for (const path of paths) {
      const entry = entries?.[path];
      const type = imageType(path);

      if (!entry || !type || urls.current.has(path)) continue;

      try {
        urls.current.set(path, URL.createObjectURL(new Blob([inflateEntry(entry)], { type })));
        added = true;
      } catch {
        urls.current.set(path, '');
      }
    }

    if (added) setVersion((version) => version + 1);
  };

  const get: SlideMedia = (path) => urls.current.get(path) || undefined;

  return { ensure, get };
}

function useNearView<T extends Element>(root: Element | null) {
  const [node, setNode] = useState<T | null>(null);
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    if (!node || near || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (records) => {
        if (records.some((record) => record.isIntersecting)) setNear(true);
      },
      { root, rootMargin: '0px 400px' },
    );

    observer.observe(node);

    return () => observer.disconnect();
  }, [near, node, root]);

  return { near, ref: setNode };
}

function Thumbnail({
  active,
  deck,
  index,
  media,
  onPick,
  root,
  slide,
}: {
  active: boolean;
  deck: Deck;
  index: number;
  media: ReturnType<typeof useMedia>;
  onPick: () => void;
  root: Element | null;
  slide: () => Slide;
}) {
  const { near, ref } = useNearView<HTMLLIElement>(root);
  const read = near ? slide() : undefined;
  const item = useRef<HTMLLIElement | null>(null);

  useEffect(() => {
    if (read) media.ensure(slideImages(read));
  });

  useEffect(() => {
    if (active) item.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [active]);

  return (
    <li
      ref={(node) => {
        item.current = node;
        ref(node);
      }}
    >
      <button
        aria-current={active || undefined}
        aria-label={`Slide ${index + 1}`}
        className="fb-slide-thumb fb-slide-right-1"
        onClick={onPick}
        tabIndex={-1}
        type="button"
      >
        <SlideCanvas deck={deck} media={media.get} slide={read} />
        <span aria-hidden className="fb-slide-thumb__number">
          {index + 1}
        </span>
      </button>
    </li>
  );
}

function Toolbar({
  active,
  count,
  onStep,
}: {
  active: number;
  count: number;
  onStep: (step: number) => void;
}) {
  return (
    <div aria-label="Slides" className="fb-file-view__toolbar" role="toolbar">
      <span aria-live="polite" className="fb-file-view__toolbar-status">
        Slide {formatCount(active + 1)} / {formatCount(count)}
      </span>
      <div className="fb-file-view__toolbar-group">
        <Button
          aria-label="Previous slide"
          className="fb-file-view__tool"
          disabled={active === 0}
          onClick={() => onStep(-1)}
          size="icon"
          type="button"
          variant="ghost"
        >
          <ChevronLeftIcon aria-hidden size={16} />
        </Button>
        <Button
          aria-label="Next slide"
          className="fb-file-view__tool"
          disabled={active >= count - 1}
          onClick={() => onStep(1)}
          size="icon"
          type="button"
          variant="ghost"
        >
          <ChevronRightIcon aria-hidden size={16} />
        </Button>
      </div>
    </div>
  );
}

const TYPING = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

const caches = new WeakMap<Record<string, Uint8Array>, Map<string, Slide>>();

function slideCache(files: Record<string, Uint8Array>): Map<string, Slide> {
  let cache = caches.get(files);

  if (!cache) {
    cache = new Map();
    caches.set(files, cache);
  }

  return cache;
}

function DeckView({
  deck,
  file,
  files,
  mediaEntries,
}: {
  deck: Deck;
  file: FileViewerProps['file'];
  files: Record<string, Uint8Array>;
  mediaEntries: Record<string, DeferredEntry>;
}) {
  const [active, setActive] = useState(0);
  const [strip, setStrip] = useState<HTMLOListElement | null>(null);
  const media = useMedia(mediaEntries);
  const cache = slideCache(files);
  const count = deck.paths.length;

  const slideAt = (index: number): Slide => {
    const path = deck.paths[index];
    let slide = cache.get(path);

    if (!slide) {
      try {
        slide = readSlide(files, path);
      } catch {
        slide = { shapes: [], notes: [] };
      }

      cache.set(path, slide);
    }

    return slide;
  };

  const current = slideAt(active);

  useEffect(() => {
    media.ensure(slideImages(current));
  });

  const go = (index: number) => setActive(Math.max(0, Math.min(count - 1, index)));

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;

    if (TYPING.has(target.tagName) || target.isContentEditable) return;

    const to =
      event.key === 'ArrowRight' || event.key === 'PageDown'
        ? active + 1
        : event.key === 'ArrowLeft' || event.key === 'PageUp'
          ? active - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? count - 1
              : undefined;

    if (to === undefined) return;

    event.preventDefault();
    go(to);
  };

  const notes: ReactNode =
    current.notes.length > 0 ? (
      <details className="fb-slide-notes">
        <summary>Speaker notes</summary>
        <div className="fb-slide-notes__body">
          {current.notes.map((line, index) => (
            <p key={index}>{line}</p>
          ))}
        </div>
      </details>
    ) : null;

  return (
    <div className="fb-file-view--deck" onKeyDown={onKeyDown}>
      <Toolbar active={active} count={count} onStep={(step) => go(active + step)} />
      <div className="fb-slide-stage">
        <div
          aria-label={`Slide ${formatCount(active + 1)} of ${formatCount(count)}`}
          aria-roledescription="slide"
          className="fb-slide-stage__slide"
          role="region"
          style={{ ['--fb-slide-aspect' as string]: deck.width / deck.height }}
          tabIndex={0}
        >
          <SlideCanvas deck={deck} media={media.get} slide={current} />
        </div>
      </div>
      {notes}
      {count > 1 ? (
        <ol aria-label="Slide thumbnails" className="fb-slide-strip" ref={setStrip}>
          {deck.paths.map((path, index) => (
            <Thumbnail
              active={index === active}
              deck={deck}
              index={index}
              key={path}
              media={media}
              onPick={() => go(index)}
              root={strip}
              slide={() => slideAt(index)}
            />
          ))}
        </ol>
      ) : null}
      {deck.total > count ? (
        <ViewerDownloadNotice file={file}>
          Showing the first {formatCount(count)} of {formatCount(deck.total)} slides.
        </ViewerDownloadNotice>
      ) : null}
    </div>
  );
}

/**
 * A PowerPoint deck as slides: each drawn at its real size and place, with its theme colors,
 * backgrounds, text styles, pictures and tables, one at a time on a stage with Previous and Next,
 * the arrow keys, a strip of thumbnails and the speaker notes. The Office worker unzips the deck's
 * XML and leaves its images compressed; each is inflated only when a slide on screen shows it.
 */
export default function PowerPointViewer({ caps, file }: FileViewerProps) {
  const limit = caps.pages ?? 100;
  const byteLimit = caps.bytes ?? Infinity;
  const tooLarge = file.blob.size > byteLimit;
  const result = useOffice({ blob: file.blob, kind: 'powerpoint', skip: tooLarge });
  const deck = useMemo(() => {
    if (!result || !('files' in result)) return undefined;

    try {
      return readDeck(result.files, limit);
    } catch {
      return null;
    }
  }, [limit, result]);

  if (tooLarge) return <ViewerTooLarge file={file} limit={byteLimit} />;

  if ((result && 'error' in result) || deck === null) {
    return (
      <ViewerDownloadNotice file={file}>
        {officeMessage(result && 'error' in result ? result.error : 'invalid', 'PowerPoint')}
      </ViewerDownloadNotice>
    );
  }

  if (!deck || !result || !('files' in result)) return <ViewerLoading label="Reading slides…" />;

  if (deck.paths.length === 0) return <ViewerNotice>This presentation has no slides.</ViewerNotice>;

  return <DeckView deck={deck} file={file} files={result.files} mediaEntries={result.media} />;
}

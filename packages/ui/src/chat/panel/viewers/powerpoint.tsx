'use client';

import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { Button } from '../../../components/button.js';
import ChevronLeftIcon from '../../../icons/icons/ChevronLeftIcon.js';
import ChevronRightIcon from '../../../icons/icons/ChevronRightIcon.js';
import type { FileViewerProps } from '../file-viewers.js';
import {
  formatCount,
  ViewerDownload,
  ViewerLoading,
  ViewerNotice,
  ViewerTooLarge,
} from './notice.js';
import { type DeferredEntry, inflateEntry, officeMessage } from './office-zip.js';
import { imageType } from './pptx-parts.js';
import {
  type Box,
  type Deck,
  EMU_PER_POINT,
  readDeck,
  readSlide,
  type Slide,
  type SlideShape,
  slideImages,
  type TableCell,
  type TextBody,
  type TextParagraph,
} from './pptx-read.js';
import { useOffice } from './use-office.js';

/** The size a run shows at when neither it nor its layout and master set one, in points. */
const DEFAULT_POINTS = 18;

type Media = (path: string) => string | undefined;

type Units = { width: number; height: number };

const percent = (value: number, of: number) => `${(value / of) * 100}%`;

/** A length in EMU as a share of the slide's width, so it scales with the slide. */
const cqw = (emu: number, units: Units) => `${(emu / units.width) * 100}cqw`;

const points = (value: number, units: Units) => cqw(value * EMU_PER_POINT, units);

function boxStyle(box: Box, units: Units, shape?: SlideShape): CSSProperties {
  const turns = [
    shape?.rotation ? `rotate(${shape.rotation}deg)` : '',
    shape?.type === 'picture' || shape?.type === 'line'
      ? `${shape.flipH ? 'scaleX(-1)' : ''} ${shape.flipV ? 'scaleY(-1)' : ''}`
      : '',
  ]
    .join(' ')
    .trim();

  return {
    height: percent(box.height, units.height),
    left: percent(box.x, units.width),
    top: percent(box.y, units.height),
    transform: turns || undefined,
    width: percent(box.width, units.width),
  };
}

function Paragraph({ paragraph, units }: { paragraph: TextParagraph; units: Units }) {
  const size = paragraph.runs.find((run) => run.size)?.size ?? paragraph.size ?? DEFAULT_POINTS;
  const hanging = paragraph.bullet && paragraph.indent < 0;
  const style: CSSProperties = {
    fontSize: points(size, units),
    lineHeight: paragraph.lineHeight ? paragraph.lineHeight * 1.2 : undefined,
    marginBottom: paragraph.spaceAfter ? points(paragraph.spaceAfter, units) : undefined,
    marginTop: paragraph.spaceBefore ? points(paragraph.spaceBefore, units) : undefined,
    paddingLeft: paragraph.marginLeft ? cqw(paragraph.marginLeft, units) : undefined,
    textAlign: paragraph.align,
    textIndent: !hanging && paragraph.indent ? cqw(paragraph.indent, units) : undefined,
  };

  return (
    <p className="fb-slide__paragraph" style={style}>
      {paragraph.bullet ? (
        <span
          aria-hidden
          className="fb-slide__bullet"
          style={{
            color: paragraph.bulletColor,
            marginLeft: hanging ? cqw(paragraph.indent, units) : undefined,
            width: hanging ? cqw(-paragraph.indent, units) : undefined,
          }}
        >
          {paragraph.bullet}
          {hanging ? null : ' '}
        </span>
      ) : null}
      {paragraph.runs.length === 0 ? <br /> : null}
      {paragraph.runs.map((run, index) =>
        run.text === '\n' ? (
          <br key={index} />
        ) : (
          <span
            key={index}
            style={{
              color: run.color,
              fontFamily: run.font ? `"${run.font}", var(--fb-font-sans, sans-serif)` : undefined,
              fontSize: run.size ? points(run.size, units) : undefined,
              fontStyle: run.italic ? 'italic' : undefined,
              fontWeight: run.bold ? 700 : undefined,
              textDecoration:
                [run.underline || run.link ? 'underline' : '', run.strike ? 'line-through' : '']
                  .join(' ')
                  .trim() || undefined,
              verticalAlign: run.baseline,
            }}
          >
            {run.text}
          </span>
        ),
      )}
    </p>
  );
}

function Text({ body, units }: { body: TextBody; units: Units }) {
  const [left, top, right, bottom] = body.insets;

  return (
    <div
      className="fb-slide__text"
      data-anchor={body.anchor}
      style={{
        padding: [top, right, bottom, left].map((inset) => cqw(inset, units)).join(' '),
        whiteSpace: body.wrap ? undefined : 'nowrap',
        writingMode: body.vertical ? 'vertical-rl' : undefined,
      }}
    >
      {body.paragraphs.map((paragraph, index) => (
        <Paragraph key={index} paragraph={paragraph} units={units} />
      ))}
    </div>
  );
}

function Cell({ cell, units }: { cell: TableCell; units: Units }) {
  return (
    <td
      colSpan={cell.colSpan > 1 ? cell.colSpan : undefined}
      rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined}
      style={{
        background: cell.fill,
        borderBottom: cell.borders.bottom,
        borderLeft: cell.borders.left,
        borderRight: cell.borders.right,
        borderTop: cell.borders.top,
      }}
    >
      {cell.text?.paragraphs.map((paragraph, index) => (
        <Paragraph key={index} paragraph={paragraph} units={units} />
      ))}
    </td>
  );
}

function Shape({ media, shape, units }: { media: Media; shape: SlideShape; units: Units }) {
  if (!shape.box) return null;

  const style = boxStyle(shape.box, units, shape);

  if (shape.type === 'picture') {
    const url = shape.image ? media(shape.image) : undefined;

    return url ? (
      <img
        alt={shape.alt}
        className="fb-slide__picture"
        draggable={false}
        src={url}
        style={style}
      />
    ) : (
      <div aria-label={shape.alt} className="fb-slide__missing" role="img" style={style} />
    );
  }

  if (shape.type === 'line') {
    const { box } = shape;
    const stroke = {
      stroke: shape.line.color,
      strokeWidth: points(shape.line.width / EMU_PER_POINT, units),
    };

    return (
      <svg
        aria-hidden
        className="fb-slide__line"
        preserveAspectRatio="none"
        style={{
          ...style,
          height: box.height ? style.height : '1px',
          width: box.width ? style.width : '1px',
        }}
        viewBox="0 0 100 100"
      >
        <line
          strokeDasharray={shape.line.dash ? '4 3' : undefined}
          style={stroke}
          vectorEffect="non-scaling-stroke"
          x1={0}
          x2={box.width ? 100 : 0}
          y1={0}
          y2={box.height ? 100 : 0}
        />
      </svg>
    );
  }

  if (shape.type === 'graphic') {
    return (
      <div className="fb-slide__graphic" style={style}>
        <span>{shape.label}</span>
      </div>
    );
  }

  if (shape.type === 'table') {
    const total = shape.table.columns.reduce((sum, width) => sum + width, 0) || 1;

    return (
      <div
        className="fb-slide__table"
        style={{ ...style, height: undefined, minHeight: style.height }}
      >
        <table>
          <colgroup>
            {shape.table.columns.map((width, index) => (
              <col key={index} style={{ width: percent(width, total) }} />
            ))}
          </colgroup>
          <tbody>
            {shape.table.rows.map((row, index) => (
              <tr
                data-banded={row.banded || undefined}
                data-header={row.header || undefined}
                key={index}
                style={{ height: row.height ? cqw(row.height, units) : undefined }}
              >
                {row.cells.map((cell, column) => (
                  <Cell cell={cell} key={column} units={units} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  const fill = shape.fill;
  const minSide = Math.min(shape.box.width, shape.box.height);

  return (
    <div
      className="fb-slide__shape"
      style={{
        ...style,
        background: fill
          ? 'color' in fill
            ? fill.color
            : 'gradient' in fill
              ? fill.gradient
              : media(fill.image)
                ? `center / cover no-repeat url("${media(fill.image)}")`
                : undefined
          : undefined,
        borderRadius:
          shape.geometry === 'ellipse'
            ? '50%'
            : shape.radius
              ? cqw(shape.radius * minSide, units)
              : undefined,
        outline: shape.line
          ? `${points(Math.max(shape.line.width / EMU_PER_POINT, 0.5), units)} ${shape.line.dash ? 'dashed' : 'solid'} ${shape.line.color}`
          : undefined,
        outlineOffset: shape.line
          ? `calc(-1 * ${points(shape.line.width / EMU_PER_POINT / 2, units)})`
          : undefined,
      }}
    >
      {shape.text ? <Text body={shape.text} units={units} /> : null}
    </div>
  );
}

/**
 * One slide drawn at any width: a box with the slide's aspect ratio, each shape placed by its
 * share of the slide, and text sized by its share of the slide's width, so a thumbnail and the
 * stage show the same layout. Shapes with no position of their own or from their layout stack in
 * reading order instead.
 */
export function SlideCanvas({
  deck,
  label,
  media,
  slide,
}: {
  deck: Pick<Deck, 'height' | 'width'>;
  label?: string;
  media: Media;
  slide: Slide | undefined;
}) {
  const units = { width: deck.width, height: deck.height };
  const background = slide?.background;
  const placed = slide?.shapes.filter((shape) => shape.box) ?? [];
  const flowing = slide?.shapes.filter((shape) => !shape.box) ?? [];
  const backgroundImage = background && 'image' in background ? media(background.image) : undefined;

  return (
    <div
      aria-label={label}
      className="fb-slide"
      role={label ? 'img' : undefined}
      style={{
        aspectRatio: `${deck.width} / ${deck.height}`,
        background: background
          ? 'color' in background
            ? background.color
            : 'gradient' in background
              ? background.gradient
              : backgroundImage
                ? `center / cover no-repeat url("${backgroundImage}")`
                : '#ffffff'
          : '#ffffff',
      }}
    >
      {placed.map((shape, index) => (
        <Shape key={index} media={media} shape={shape} units={units} />
      ))}
      {flowing.length > 0 ? (
        <div className="fb-slide__flow">
          {flowing.map((shape, index) =>
            shape.type === 'shape' && shape.text ? (
              <Text body={shape.text} key={index} units={units} />
            ) : shape.type === 'picture' && shape.image && media(shape.image) ? (
              <img alt={shape.alt} key={index} src={media(shape.image)} />
            ) : null,
          )}
        </div>
      ) : null}
    </div>
  );
}

/** Object URLs for a deck's images, each inflated the first time a slide on screen asks for it. */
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

  const get: Media = (path) => urls.current.get(path) || undefined;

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
        className="fb-slide-thumb"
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
  const cache = useMemo(() => new Map<string, Slide>(), [files]);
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
        <ViewerNotice action={<ViewerDownload file={file} />}>
          Showing the first {formatCount(count)} of {formatCount(deck.total)} slides.
        </ViewerNotice>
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
      <ViewerNotice action={<ViewerDownload file={file} />}>
        {officeMessage(result && 'error' in result ? result.error : 'invalid', 'PowerPoint')}
      </ViewerNotice>
    );
  }

  if (!deck || !result || !('files' in result)) return <ViewerLoading label="Reading slides…" />;

  if (deck.paths.length === 0) return <ViewerNotice>This presentation has no slides.</ViewerNotice>;

  return <DeckView deck={deck} file={file} files={result.files} mediaEntries={result.media} />;
}

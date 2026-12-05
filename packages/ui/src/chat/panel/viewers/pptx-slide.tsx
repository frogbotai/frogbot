'use client';

import type { CSSProperties } from 'react';

import {
  type Box,
  type Deck,
  EMU_PER_POINT,
  type Slide,
  type SlideShape,
  type TableCell,
  type TextBody,
  type TextParagraph,
} from './pptx-read.js';

/** Where a slide's image parts come from: an object URL for a part, once it's inflated. */
export type SlideMedia = (path: string) => string | undefined;

const DEFAULT_POINTS = 18;

type Units = { width: number; height: number };

const percent = (value: number, of: number) => `${(value / of) * 100}%`;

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

function Shape({ media, shape, units }: { media: SlideMedia; shape: SlideShape; units: Units }) {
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
  media: SlideMedia;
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

import { colorIn, colorMapOf, fillOf, readTheme, schemeColor } from './pptx-color.js';
import {
  type Box,
  child,
  children,
  type Context,
  type Deck,
  DEFAULT_SLIDE_SIZE,
  descendant,
  EMU_PER_POINT,
  type Fill,
  flag,
  numberAttribute,
  type Part,
  related,
  RELATIONSHIPS,
  relationships,
  type Slide,
  type SlideShape,
  type TableCell,
  xmlOf,
} from './pptx-model.js';
import { imageType } from './pptx-parts.js';
import {
  boxOf,
  inherited,
  type Layers,
  placeholderOf,
  readTextBody,
  TITLE_TYPES,
} from './pptx-text.js';

const SLIDE = /^ppt\/slides\/slide(\d+)\.xml$/;

function slideOrder(files: Record<string, Uint8Array>): string[] {
  const found = Object.keys(files)
    .filter((name) => SLIDE.test(name))
    .sort((left, right) => Number(SLIDE.exec(left)?.[1]) - Number(SLIDE.exec(right)?.[1]));

  const targets = relationships(files, 'ppt/presentation.xml');
  const listed = Array.from(
    xmlOf(files['ppt/presentation.xml'])?.getElementsByTagNameNS('*', 'sldId') ?? [],
  )
    .map((slide) => targets.get(slide.getAttributeNS(RELATIONSHIPS, 'id') ?? '')?.target)
    .filter((path): path is string => path !== undefined && found.includes(path));

  return listed.length > 0 ? listed : found;
}

/** The deck's slide size and its first `limit` slides in presentation order, and how many there are. */
export function readDeck(files: Record<string, Uint8Array>, limit: number): Deck {
  const size = descendant(xmlOf(files['ppt/presentation.xml']), 'sldSz');
  const width = numberAttribute(size, 'cx');
  const height = numberAttribute(size, 'cy');
  const order = slideOrder(files);

  return {
    width: width && width > 0 ? width : DEFAULT_SLIDE_SIZE.width,
    height: height && height > 0 ? height : DEFAULT_SLIDE_SIZE.height,
    paths: order.slice(0, limit),
    total: order.length,
  };
}

type Transform = (box: Box) => Box;

const identity: Transform = (box) => box;

function shapeBase(element: Element, properties: Element | undefined, box: Box | undefined) {
  const transform = child(properties, 'xfrm');
  const rotation = (numberAttribute(transform, 'rot') ?? 0) / 60_000;

  return {
    box,
    name: child(element, 'nvSpPr', 'cNvPr')?.getAttribute('name') ?? '',
    rotation: rotation || undefined,
    flipH: flag(transform, 'flipH') || undefined,
    flipV: flag(transform, 'flipV') || undefined,
  };
}

function lineOf(properties: Element | undefined, style: Element | undefined, context: Context) {
  const line = child(properties, 'ln');

  if (child(line, 'noFill')) return undefined;

  const color =
    colorIn(child(line, 'solidFill'), context) ??
    ((numberAttribute(child(style, 'lnRef'), 'idx') ?? 0) > 0
      ? colorIn(child(style, 'lnRef'), context)
      : undefined);

  if (!color) return undefined;

  const dash = child(line, 'prstDash')?.getAttribute('val');

  return {
    color,
    width: numberAttribute(line, 'w') ?? EMU_PER_POINT * 0.75,
    dash: dash !== undefined && dash !== null && dash !== 'solid' ? true : undefined,
  };
}

function hidden(element: Element): boolean {
  return Array.from(element.getElementsByTagNameNS('*', 'cNvPr'))
    .slice(0, 1)
    .some((item) => flag(item, 'hidden'));
}

type ShapeContext = Context & { layers: Layers; transform: Transform; decor: boolean };

function readShape(element: Element, context: ShapeContext): SlideShape | undefined {
  const properties = child(element, 'spPr');
  const placeholder = placeholderOf(element);

  if (context.decor && placeholder) return undefined;

  const defaults = inherited(placeholder, context.layers);
  const ownBox = boxOf(child(properties, 'xfrm'));
  const box = ownBox ?? defaults.find((item) => item.box)?.box;
  const style = child(element, 'style') ?? defaults.find((item) => item.style)?.style;
  const fillValue = fillOf(properties, context);
  const fillRef = child(style, 'fillRef');
  const fill =
    fillValue === null
      ? undefined
      : (fillValue ??
        ((numberAttribute(fillRef, 'idx') ?? 0) > 0
          ? (() => {
              const color = colorIn(fillRef, context);

              return color ? ({ color } satisfies Fill) : undefined;
            })()
          : undefined));

  const geometry = child(properties, 'prstGeom')?.getAttribute('prst') ?? 'rect';
  const line = lineOf(properties, style, context);
  const fontColor = colorIn(child(style, 'fontRef'), context);
  const title = placeholder ? TITLE_TYPES.has(placeholder.type) : false;
  const text = readTextBody(
    child(element, 'txBody'),
    {
      levelLayers: (level) => defaults.map((item) => item.levels.get(level)),
      fontColor: fontColor ?? schemeColor(context, 'tx1'),
      title,
    },
    defaults.map((item) => item.bodyProperties),
    context,
  );

  if (element.localName === 'cxnSp' || geometry === 'line' || geometry.includes('Connector')) {
    return line
      ? {
          type: 'line',
          ...shapeBase(element, properties, box && context.transform(box)),
          line,
        }
      : undefined;
  }

  if (!text && !fill && !line) return undefined;

  const adjust = children(child(properties, 'prstGeom', 'avLst'), 'gd')
    .find((guide) => guide.getAttribute('name') === 'adj')
    ?.getAttribute('fmla');

  const radius =
    geometry === 'roundRect'
      ? Number(/val\s+(\d+)/.exec(adjust ?? '')?.[1] ?? 16_667) / 100_000
      : undefined;

  return {
    type: 'shape',
    ...shapeBase(element, properties, box && context.transform(box)),
    fill: fill ?? undefined,
    line,
    geometry: geometry === 'ellipse' ? 'ellipse' : geometry === 'roundRect' ? 'roundRect' : 'rect',
    radius,
    text,
  };
}

function readPicture(element: Element, context: ShapeContext): SlideShape | undefined {
  const properties = child(element, 'spPr');
  const placeholder = placeholderOf(element);
  const box =
    boxOf(child(properties, 'xfrm')) ??
    inherited(placeholder, context.layers).find((item) => item.box)?.box;

  const id = descendant(child(element, 'blipFill'), 'blip')?.getAttributeNS(RELATIONSHIPS, 'embed');
  const target = id ? context.rels.get(id) : undefined;
  const description = child(element, 'nvPicPr', 'cNvPr');

  return {
    type: 'picture',
    ...shapeBase(element, properties, box && context.transform(box)),
    name: description?.getAttribute('name') ?? '',
    image: target && imageType(target) ? target : undefined,
    alt: description?.getAttribute('descr') || description?.getAttribute('name') || 'Picture',
  };
}

function borderOf(line: Element | undefined, context: Context): string | undefined {
  if (!line || child(line, 'noFill')) return undefined;

  const color = colorIn(child(line, 'solidFill'), context);

  return color
    ? `${Math.max(1, Math.round((numberAttribute(line, 'w') ?? 12_700) / EMU_PER_POINT))}px solid ${color}`
    : undefined;
}

function readTable(element: Element, context: ShapeContext): SlideShape | undefined {
  const table = descendant(element, 'tbl');

  if (!table) return undefined;

  const tableProperties = child(table, 'tblPr');
  const header = flag(tableProperties, 'firstRow') ?? false;
  const banded = flag(tableProperties, 'bandRow') ?? false;
  const columns = children(child(table, 'tblGrid'), 'gridCol').map(
    (column) => numberAttribute(column, 'w') ?? 0,
  );

  const textColor = schemeColor(context, 'tx1');
  const styled = Boolean(child(tableProperties, 'tableStyleId')) || header || banded;
  const rowFill = (index: number) => {
    if (!styled) return undefined;
    if (header && index === 0) return schemeColor(context, 'accent1');

    const body = header ? index - 1 : index;

    return schemeColor(context, 'accent1', banded && body % 2 === 0 ? 0.28 : 0.14);
  };

  const rows = children(table, 'tr').map((row, index) => ({
    height: numberAttribute(row, 'h') ?? 0,
    header: header && index === 0,
    banded: banded && (header ? index - 1 : index) % 2 === 0 && !(header && index === 0),
    cells: children(row, 'tc')
      .filter((cell) => !flag(cell, 'hMerge') && !flag(cell, 'vMerge'))
      .map((cell): TableCell => {
        const properties = child(cell, 'tcPr');
        const fill = fillOf(properties, context);

        return {
          text: readTextBody(
            child(cell, 'txBody'),
            {
              levelLayers: () => [],
              fontColor: header && index === 0 ? schemeColor(context, 'lt1') : textColor,
              title: false,
            },
            [],
            context,
          ),
          fill: fill === null ? undefined : fill && 'color' in fill ? fill.color : rowFill(index),
          colSpan: numberAttribute(cell, 'gridSpan') ?? 1,
          rowSpan: numberAttribute(cell, 'rowSpan') ?? 1,
          borders: {
            top: borderOf(child(properties, 'lnT'), context),
            right: borderOf(child(properties, 'lnR'), context),
            bottom: borderOf(child(properties, 'lnB'), context),
            left: borderOf(child(properties, 'lnL'), context),
          },
        };
      }),
  }));

  const box = boxOf(child(element, 'xfrm'));

  return {
    type: 'table',
    box: box && context.transform(box),
    name: child(element, 'nvGraphicFramePr', 'cNvPr')?.getAttribute('name') ?? '',
    table: { columns, rows, header },
  };
}

function readGraphic(element: Element, context: ShapeContext): SlideShape | undefined {
  if (descendant(element, 'tbl')) return readTable(element, context);

  const uri = descendant(element, 'graphicData')?.getAttribute('uri') ?? '';
  const box = boxOf(child(element, 'xfrm'));

  return {
    type: 'graphic',
    box: box && context.transform(box),
    name: child(element, 'nvGraphicFramePr', 'cNvPr')?.getAttribute('name') ?? '',
    label: uri.includes('chart') ? 'Chart' : uri.includes('diagram') ? 'Diagram' : 'Object',
  };
}

function groupTransform(element: Element, outer: Transform): Transform {
  const transform = child(element, 'grpSpPr', 'xfrm');
  const box = boxOf(transform);
  const childOffset = child(transform, 'chOff');
  const childExtent = child(transform, 'chExt');
  const cx = numberAttribute(childOffset, 'x') ?? 0;
  const cy = numberAttribute(childOffset, 'y') ?? 0;
  const cw = numberAttribute(childExtent, 'cx');
  const ch = numberAttribute(childExtent, 'cy');

  if (!box || !cw || !ch) return outer;

  const scaleX = box.width / cw;
  const scaleY = box.height / ch;

  return (inner) =>
    outer({
      x: box.x + (inner.x - cx) * scaleX,
      y: box.y + (inner.y - cy) * scaleY,
      width: inner.width * scaleX,
      height: inner.height * scaleY,
    });
}

function readTree(tree: Element | undefined, context: ShapeContext): SlideShape[] {
  const shapes: SlideShape[] = [];

  for (const element of children(tree)) {
    if (hidden(element)) continue;

    const read =
      element.localName === 'sp' || element.localName === 'cxnSp'
        ? readShape(element, context)
        : element.localName === 'pic'
          ? context.decor && placeholderOf(element)
            ? undefined
            : readPicture(element, context)
          : element.localName === 'graphicFrame'
            ? readGraphic(element, context)
            : element.localName === 'grpSp'
              ? readTree(element, {
                  ...context,
                  transform: groupTransform(element, context.transform),
                })
              : element.localName === 'AlternateContent'
                ? readTree(child(element, 'Fallback') ?? child(element, 'Choice'), context)
                : undefined;

    if (Array.isArray(read)) shapes.push(...read);
    else if (read) shapes.push(read);
  }

  return shapes;
}

function backgroundOf(part: Part | undefined, context: Context): Fill | undefined {
  const background = descendant(part?.xml, 'bg');

  if (!background) return undefined;

  const properties = child(background, 'bgPr');

  if (properties) return fillOf(properties, context) ?? undefined;

  const reference = child(background, 'bgRef');
  const color = colorIn(reference, context);

  return color ? { color } : undefined;
}

function partOf(files: Record<string, Uint8Array>, path: string | undefined): Part | undefined {
  const xml = path ? xmlOf(files[path]) : undefined;

  return path && xml ? { path, xml } : undefined;
}

function relsMap(files: Record<string, Uint8Array>, path: string): Map<string, string> {
  return new Map([...relationships(files, path)].map(([id, { target }]) => [id, target]));
}

function notesOf(files: Record<string, Uint8Array>, path: string): string[] {
  const notes = partOf(files, related(files, path, 'notesSlide'));
  const tree = descendant(notes?.xml, 'spTree');
  const body = children(tree, 'sp').filter((shape) => placeholderOf(shape)?.type === 'body');

  return body.flatMap((shape) =>
    children(child(shape, 'txBody'), 'p')
      .map((paragraph) =>
        children(paragraph)
          .map((run) => (run.localName === 'br' ? '\n' : (child(run, 't')?.textContent ?? '')))
          .join(''),
      )
      .filter((text) => text.trim() !== ''),
  );
}

/**
 * Reads one slide to draw: its background (its own, else its layout's, else its master's), the
 * master's and layout's own shapes unless the slide hides them, then its shapes, each placeholder
 * placed and styled as its layout and master say, and its speaker notes. Images are named by
 * their part, for the viewer to inflate only when it shows them.
 */
export function readSlide(files: Record<string, Uint8Array>, path: string): Slide {
  const slide = partOf(files, path);
  const layout = partOf(files, related(files, path, 'slideLayout'));
  const master = layout ? partOf(files, related(files, layout.path, 'slideMaster')) : undefined;
  const theme = readTheme(files, master ? related(files, master.path, 'theme') : undefined);
  const colorMap = colorMapOf(master?.xml, layout?.xml);
  const layers: Layers = {
    layout: descendant(layout?.xml, 'spTree'),
    master: descendant(master?.xml, 'spTree'),
    masterStyles: descendant(master?.xml, 'txStyles'),
  };

  const contextFor = (part: Part | undefined): Context => ({
    files,
    theme,
    colorMap,
    rels: part ? relsMap(files, part.path) : new Map(),
  });

  const background = backgroundOf(slide, contextFor(slide)) ??
    backgroundOf(layout, contextFor(layout)) ??
    backgroundOf(master, contextFor(master)) ?? {
      color: schemeColor(contextFor(slide), 'bg1') ?? '#ffffff',
    };

  const shows = (part: Part | undefined) =>
    part?.xml.documentElement.getAttribute('showMasterSp') !== '0';

  const decor = (part: Part | undefined, show: boolean) =>
    show && part
      ? readTree(descendant(part.xml, 'spTree'), {
          ...contextFor(part),
          layers: {},
          transform: identity,
          decor: true,
        })
      : [];

  return {
    background,
    shapes: [
      ...decor(master, shows(slide) && shows(layout)),
      ...decor(layout, shows(slide)),
      ...(slide
        ? readTree(descendant(slide.xml, 'spTree'), {
            ...contextFor(slide),
            layers,
            transform: identity,
            decor: false,
          })
        : []),
    ],
    notes: notesOf(files, path),
  };
}

/** The image parts a slide shows, for the viewer to inflate. */
export function slideImages(slide: Slide): string[] {
  const images = new Set<string>();

  if (slide.background && 'image' in slide.background) images.add(slide.background.image);

  for (const shape of slide.shapes) {
    if (shape.type === 'picture' && shape.image) images.add(shape.image);
    if (shape.type === 'shape' && shape.fill && 'image' in shape.fill) images.add(shape.fill.image);
  }

  return [...images];
}

export {
  type Box,
  type Deck,
  DEFAULT_SLIDE_SIZE,
  EMU_PER_POINT,
  type Fill,
  type Insets,
  type Slide,
  type SlideShape,
  type SlideTable,
  type TableCell,
  type TextBody,
  type TextParagraph,
  type TextRun,
} from './pptx-model.js';
export { autoNumber } from './pptx-text.js';

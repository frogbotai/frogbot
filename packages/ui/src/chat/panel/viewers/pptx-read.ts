import { imageType } from './pptx-parts.js';

const RELATIONSHIPS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const SLIDE = /^ppt\/slides\/slide(\d+)\.xml$/;

/** The size PowerPoint gives a new 16:9 deck, in EMU, when the presentation doesn't say. */
export const DEFAULT_SLIDE_SIZE = { width: 9_144_000, height: 5_143_500 };

/** EMU in a point: font sizes are in hundredths of a point, positions in EMU. */
export const EMU_PER_POINT = 12_700;

const DEFAULT_INSETS: Insets = [91_440, 45_720, 91_440, 45_720];

const utf8 = new TextDecoder();

/** A box on the slide, in EMU from its top left corner. */
export type Box = { x: number; y: number; width: number; height: number };

/** Left, top, right and bottom insets, in EMU. */
export type Insets = [number, number, number, number];

/** A fill, resolved to CSS: a color, a gradient, or an image part. */
export type Fill = { color: string } | { gradient: string } | { image: string };

export type TextRun = {
  text: string;
  /** Points, already scaled by any autofit. */
  size?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string;
  font?: string;
  baseline?: 'sub' | 'super';
  link?: boolean;
};

export type TextParagraph = {
  align: 'left' | 'center' | 'right' | 'justify';
  level: number;
  /** A bullet character, or the number it shows, such as `3.`. */
  bullet?: string;
  bulletColor?: string;
  /** Left margin and first-line indent, in EMU. */
  marginLeft: number;
  indent: number;
  /** Line height as a multiple of the font size. */
  lineHeight?: number;
  /** Space before and after, in points. */
  spaceBefore?: number;
  spaceAfter?: number;
  runs: TextRun[];
  /** The size an empty paragraph keeps its line at, in points. */
  size?: number;
};

export type TextBody = {
  anchor: 'top' | 'middle' | 'bottom';
  insets: Insets;
  paragraphs: TextParagraph[];
  vertical?: boolean;
  wrap: boolean;
};

type ShapeBase = {
  box?: Box;
  rotation?: number;
  flipH?: boolean;
  flipV?: boolean;
  name: string;
};

export type SlideShape =
  | (ShapeBase & {
      type: 'shape';
      fill?: Fill;
      line?: { color: string; width: number; dash?: boolean };
      geometry: 'rect' | 'roundRect' | 'ellipse';
      radius?: number;
      text?: TextBody;
    })
  | (ShapeBase & { type: 'line'; line: { color: string; width: number; dash?: boolean } })
  | (ShapeBase & { type: 'picture'; image?: string; alt: string })
  | (ShapeBase & { type: 'table'; table: SlideTable })
  | (ShapeBase & { type: 'graphic'; label: string });

export type TableCell = {
  text?: TextBody;
  fill?: string;
  colSpan: number;
  rowSpan: number;
  borders: { top?: string; right?: string; bottom?: string; left?: string };
};

export type SlideTable = {
  columns: number[];
  rows: { height: number; cells: TableCell[]; header: boolean; banded: boolean }[];
  header: boolean;
};

/** One slide, ready to draw: its background, its shapes back to front, and its speaker notes. */
export type Slide = {
  background?: Fill;
  shapes: SlideShape[];
  notes: string[];
};

/** A deck's size and its slides in order, which `readSlide` reads one at a time. */
export type Deck = {
  width: number;
  height: number;
  paths: string[];
  total: number;
};

type Part = { path: string; xml: Document };

type Theme = { colors: Map<string, string>; major?: string; minor?: string };

type Context = {
  files: Record<string, Uint8Array>;
  theme: Theme;
  /** The color map from the master: `bg1` to `lt1` and so on. */
  colorMap: Map<string, string>;
  rels: Map<string, string>;
};

type Placeholder = { type: string; index?: string };

type Defaults = {
  levels: Map<number, Element>;
  bodyProperties?: Element;
  style?: Element;
  box?: Box;
};

const parsed = new WeakMap<Uint8Array, Document | null>();

function xmlOf(data: Uint8Array | undefined): Document | undefined {
  if (!data) return undefined;

  if (!parsed.has(data)) {
    const document = new DOMParser().parseFromString(utf8.decode(data), 'application/xml');

    parsed.set(data, document.getElementsByTagName('parsererror').length > 0 ? null : document);
  }

  return parsed.get(data) ?? undefined;
}

function children(element: Element | undefined, name?: string): Element[] {
  if (!element) return [];

  return Array.from(element.children).filter((child) => !name || child.localName === name);
}

function child(element: Element | undefined, ...path: string[]): Element | undefined {
  let current = element;

  for (const name of path) current = children(current, name)[0];

  return current;
}

function descendant(element: Element | Document | undefined, name: string): Element | undefined {
  return element ? (element.getElementsByTagNameNS('*', name)[0] ?? undefined) : undefined;
}

function numberAttribute(element: Element | undefined, name: string): number | undefined {
  const value = element?.getAttribute(name);

  if (value === null || value === undefined || value === '') return undefined;

  const number = Number(value);

  return Number.isFinite(number) ? number : undefined;
}

function flag(element: Element | undefined, name: string): boolean | undefined {
  const value = element?.getAttribute(name);

  if (value === null || value === undefined) return undefined;

  return value === '1' || value === 'true';
}

function resolvePath(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);

  const parts = base.split('/').slice(0, -1);

  for (const part of target.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.') parts.push(part);
  }

  return parts.join('/');
}

type Relationship = { target: string; type: string };

function relationships(files: Record<string, Uint8Array>, path: string): Map<string, Relationship> {
  const slash = path.lastIndexOf('/');
  const rels = `${path.slice(0, slash)}/_rels/${path.slice(slash + 1)}.rels`;
  const targets = new Map<string, Relationship>();

  for (const rel of Array.from(xmlOf(files[rels])?.getElementsByTagName('Relationship') ?? [])) {
    const id = rel.getAttribute('Id');
    const target = rel.getAttribute('Target');

    if (id && target && rel.getAttribute('TargetMode') !== 'External') {
      targets.set(id, { target: resolvePath(path, target), type: rel.getAttribute('Type') ?? '' });
    }
  }

  return targets;
}

function related(files: Record<string, Uint8Array>, path: string, type: string) {
  for (const { target, type: kind } of relationships(files, path).values()) {
    if (kind.endsWith(`/${type}`)) return target;
  }

  return undefined;
}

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

/* Colors */

const PRESET_COLORS: Record<string, string> = {
  black: '000000',
  white: 'FFFFFF',
  red: 'FF0000',
  green: '008000',
  blue: '0000FF',
  yellow: 'FFFF00',
  gray: '808080',
  grey: '808080',
  darkGray: 'A9A9A9',
  lightGray: 'D3D3D3',
  orange: 'FFA500',
};

const DEFAULT_COLOR_MAP: Record<string, string> = {
  bg1: 'lt1',
  tx1: 'dk1',
  bg2: 'lt2',
  tx2: 'dk2',
};

type Rgb = [number, number, number];

function hexRgb(hex: string): Rgb | undefined {
  if (!/^[0-9a-f]{6}$/i.test(hex)) return undefined;

  return [0, 2, 4].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as Rgb;
}

function rgbToHsl([r, g, b]: Rgb): Rgb {
  const [red, green, blue] = [r / 255, g / 255, b / 255];
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const light = (max + min) / 2;

  if (max === min) return [0, 0, light];

  const delta = max - min;
  const saturation = light > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  const hue =
    max === red
      ? (green - blue) / delta + (green < blue ? 6 : 0)
      : max === green
        ? (blue - red) / delta + 2
        : (red - green) / delta + 4;

  return [hue / 6, saturation, light];
}

function hslToRgb([hue, saturation, light]: Rgb): Rgb {
  if (saturation === 0) return [light * 255, light * 255, light * 255];

  const q = light < 0.5 ? light * (1 + saturation) : light + saturation - light * saturation;
  const p = 2 * light - q;
  const channel = (t: number) => {
    const at = t < 0 ? t + 1 : t > 1 ? t - 1 : t;

    if (at < 1 / 6) return p + (q - p) * 6 * at;
    if (at < 1 / 2) return q;
    if (at < 2 / 3) return p + (q - p) * (2 / 3 - at) * 6;

    return p;
  };

  return [channel(hue + 1 / 3) * 255, channel(hue) * 255, channel(hue - 1 / 3) * 255];
}

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));

/** Applies DrawingML's color changes, such as `lumMod` and `lumOff` for theme tints. */
function modify(rgb: Rgb, element: Element): { rgb: Rgb; alpha: number } {
  let color = rgb;
  let alpha = 1;

  for (const change of children(element)) {
    const value = (numberAttribute(change, 'val') ?? 0) / 100_000;

    if (change.localName === 'alpha') alpha = clamp(value);
    else if (change.localName === 'tint')
      color = color.map((c) => c + (255 - c) * (1 - value)) as Rgb;
    else if (change.localName === 'shade') color = color.map((c) => c * value) as Rgb;
    else if (change.localName === 'lumMod' || change.localName === 'lumOff') {
      const [hue, saturation, light] = rgbToHsl(color);
      const next = change.localName === 'lumMod' ? light * value : light + value;

      color = hslToRgb([hue, saturation, clamp(next)]);
    } else if (change.localName === 'satMod') {
      const [hue, saturation, light] = rgbToHsl(color);

      color = hslToRgb([hue, clamp(saturation * value), light]);
    }
  }

  return { rgb: color, alpha };
}

function css({ rgb, alpha }: { rgb: Rgb; alpha: number }): string {
  const [r, g, b] = rgb.map((c) => Math.round(clamp(c, 0, 255)));

  if (alpha < 1) return `rgb(${r} ${g} ${b} / ${Number(alpha.toFixed(3))})`;

  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

function schemeHex(context: Context, name: string): string | undefined {
  const mapped = context.colorMap.get(name) ?? DEFAULT_COLOR_MAP[name] ?? name;

  return context.theme.colors.get(mapped);
}

/** A color element's CSS color: `srgbClr`, `schemeClr`, `sysClr`, `prstClr` or `scrgbClr`. */
function colorOf(element: Element | undefined, context: Context, placeholder?: string) {
  if (!element) return undefined;

  let hex: string | undefined;

  if (element.localName === 'srgbClr') hex = element.getAttribute('val') ?? undefined;
  else if (element.localName === 'sysClr') {
    hex =
      element.getAttribute('lastClr') ??
      (element.getAttribute('val') === 'window' ? 'FFFFFF' : '000000');
  } else if (element.localName === 'prstClr') {
    hex = PRESET_COLORS[element.getAttribute('val') ?? ''];
  } else if (element.localName === 'schemeClr') {
    const name = element.getAttribute('val') ?? '';

    hex = schemeHex(context, name === 'phClr' ? (placeholder ?? 'tx1') : name);
  } else if (element.localName === 'scrgbClr') {
    const channel = (name: string) =>
      Math.round(clamp((numberAttribute(element, name) ?? 0) / 100_000) * 255);

    hex = [channel('r'), channel('g'), channel('b')]
      .map((c) => c.toString(16).padStart(2, '0'))
      .join('');
  }

  const rgb = hex ? hexRgb(hex) : undefined;

  return rgb ? css(modify(rgb, element)) : undefined;
}

const COLOR_ELEMENTS = new Set(['srgbClr', 'schemeClr', 'sysClr', 'prstClr', 'scrgbClr']);

function colorIn(element: Element | undefined, context: Context, placeholder?: string) {
  return colorOf(
    children(element).find((item) => COLOR_ELEMENTS.has(item.localName)),
    context,
    placeholder,
  );
}

/** A shape or background fill, or `null` for `noFill`, or `undefined` when there's none. */
function fillOf(properties: Element | undefined, context: Context, placeholder?: string) {
  for (const item of children(properties)) {
    if (item.localName === 'noFill') return null;

    if (item.localName === 'solidFill') {
      const color = colorIn(item, context, placeholder);

      return color ? ({ color } satisfies Fill) : undefined;
    }

    if (item.localName === 'gradFill') {
      const stops = children(child(item, 'gsLst'), 'gs')
        .map((stop) => ({
          at: (numberAttribute(stop, 'pos') ?? 0) / 1000,
          color: colorIn(stop, context, placeholder),
        }))
        .filter((stop): stop is { at: number; color: string } => stop.color !== undefined)
        .sort((left, right) => left.at - right.at);
      const angle = ((numberAttribute(child(item, 'lin'), 'ang') ?? 0) / 60_000 + 90) % 360;

      if (stops.length === 0) return undefined;

      if (stops.length === 1) return { color: stops[0].color } satisfies Fill;

      return {
        gradient: `linear-gradient(${angle}deg, ${stops.map(({ at, color }) => `${color} ${at}%`).join(', ')})`,
      } satisfies Fill;
    }

    if (item.localName === 'blipFill') {
      const id = child(item, 'blip')?.getAttributeNS(RELATIONSHIPS, 'embed');
      const image = id ? context.rels.get(id) : undefined;

      return image && imageType(image) ? ({ image } satisfies Fill) : undefined;
    }
  }

  return undefined;
}

/* Theme and masters */

function readTheme(files: Record<string, Uint8Array>, path: string | undefined): Theme {
  const xml = xmlOf(path ? files[path] : undefined) ?? xmlOf(files['ppt/theme/theme1.xml']);
  const colors = new Map<string, string>();
  const scheme = descendant(xml, 'clrScheme');

  for (const item of children(scheme)) {
    const color = children(item)[0];
    const hex =
      color?.localName === 'srgbClr'
        ? color.getAttribute('val')
        : color?.localName === 'sysClr'
          ? color.getAttribute('lastClr')
          : undefined;

    if (hex && hexRgb(hex)) colors.set(item.localName, hex);
  }

  const font = (name: string) =>
    child(descendant(xml, name), 'latin')?.getAttribute('typeface') || undefined;

  return { colors, major: font('majorFont'), minor: font('minorFont') };
}

function colorMapOf(master: Document | undefined, layout: Document | undefined) {
  const map = new Map(Object.entries(DEFAULT_COLOR_MAP));
  const element = descendant(master, 'clrMap');

  for (const { name, value } of Array.from(element?.attributes ?? [])) map.set(name, value);

  const override = descendant(descendant(layout, 'clrMapOvr'), 'overrideClrMapping');

  for (const { name, value } of Array.from(override?.attributes ?? [])) map.set(name, value);

  return map;
}

function placeholderOf(shape: Element): Placeholder | undefined {
  const ph = descendant(child(shape, 'nvSpPr') ?? child(shape, 'nvPicPr') ?? shape, 'ph');

  if (!ph) return undefined;

  return { type: ph.getAttribute('type') ?? 'body', index: ph.getAttribute('idx') ?? undefined };
}

const TITLE_TYPES = new Set(['title', 'ctrTitle']);

function samePlaceholder(left: Placeholder, right: Placeholder): boolean {
  const kind = (type: string) => (TITLE_TYPES.has(type) ? 'title' : type);

  return kind(left.type) === kind(right.type);
}

function findPlaceholder(tree: Element | undefined, wanted: Placeholder): Element | undefined {
  const shapes = children(tree).filter(
    (shape) => shape.localName === 'sp' || shape.localName === 'pic',
  );
  const placed = shapes.map((shape) => ({ shape, placeholder: placeholderOf(shape) }));

  return (
    (wanted.index !== undefined
      ? placed.find(({ placeholder }) => placeholder?.index === wanted.index)?.shape
      : undefined) ??
    placed.find(({ placeholder }) => placeholder && samePlaceholder(placeholder, wanted))?.shape
  );
}

function boxOf(transform: Element | undefined): Box | undefined {
  const offset = child(transform, 'off');
  const extent = child(transform, 'ext');
  const x = numberAttribute(offset, 'x');
  const y = numberAttribute(offset, 'y');
  const width = numberAttribute(extent, 'cx');
  const height = numberAttribute(extent, 'cy');

  if (x === undefined || y === undefined || width === undefined || height === undefined) {
    return undefined;
  }

  return { x, y, width, height };
}

function levelsOf(list: Element | undefined): Map<number, Element> {
  const levels = new Map<number, Element>();

  for (const item of children(list)) {
    const match = /^lvl(\d)pPr$/.exec(item.localName);

    if (match) levels.set(Number(match[1]) - 1, item);
  }

  return levels;
}

type Layers = {
  layout?: Element;
  master?: Element;
  masterStyles?: Element;
};

/** What a placeholder inherits from its layout, then master, then the master's text styles. */
function inherited(placeholder: Placeholder | undefined, layers: Layers): Defaults[] {
  const found: Defaults[] = [];

  if (placeholder) {
    for (const tree of [layers.layout, layers.master]) {
      const shape = findPlaceholder(tree, placeholder);

      if (!shape) continue;

      found.push({
        levels: levelsOf(child(shape, 'txBody', 'lstStyle')),
        bodyProperties: child(shape, 'txBody', 'bodyPr'),
        style: child(shape, 'style'),
        box: boxOf(child(shape, 'spPr', 'xfrm')),
      });
    }
  }

  const styleName = !placeholder
    ? 'otherStyle'
    : TITLE_TYPES.has(placeholder.type)
      ? 'titleStyle'
      : ['body', 'subTitle', 'obj', ''].includes(placeholder.type) || placeholder.index
        ? 'bodyStyle'
        : 'otherStyle';

  found.push({ levels: levelsOf(child(layers.masterStyles, styleName)) });

  return found;
}

/* Text */

const ALIGN: Record<string, TextParagraph['align']> = {
  l: 'left',
  ctr: 'center',
  r: 'right',
  just: 'justify',
  dist: 'justify',
};

const ANCHOR: Record<string, TextBody['anchor']> = { t: 'top', ctr: 'middle', b: 'bottom' };

function roman(value: number): string {
  const numerals: [number, string][] = [
    [1000, 'm'],
    [900, 'cm'],
    [500, 'd'],
    [400, 'cd'],
    [100, 'c'],
    [90, 'xc'],
    [50, 'l'],
    [40, 'xl'],
    [10, 'x'],
    [9, 'ix'],
    [5, 'v'],
    [4, 'iv'],
    [1, 'i'],
  ];
  let left = value;
  let out = '';

  for (const [size, letters] of numerals) {
    while (left >= size) {
      out += letters;
      left -= size;
    }
  }

  return out;
}

function letters(value: number): string {
  let out = '';

  for (let left = value; left > 0; left = Math.floor((left - 1) / 26)) {
    out = String.fromCharCode(97 + ((left - 1) % 26)) + out;
  }

  return out;
}

/** The label an auto-numbered paragraph shows, such as `3.`, `c)` or `IV.`. */
export function autoNumber(scheme: string, value: number): string {
  const [, kind = 'arabic', suffix = 'Period'] =
    /^(arabic|alphaLc|alphaUc|romanLc|romanUc)(.*)$/.exec(scheme) ?? [];
  const body =
    kind === 'alphaLc'
      ? letters(value)
      : kind === 'alphaUc'
        ? letters(value).toUpperCase()
        : kind === 'romanLc'
          ? roman(value)
          : kind === 'romanUc'
            ? roman(value).toUpperCase()
            : String(value);

  if (suffix.startsWith('ParenBoth')) return `(${body})`;
  if (suffix.startsWith('ParenR')) return `${body})`;
  if (suffix.startsWith('Plain')) return body;

  return `${body}.`;
}

/** The first value set at any layer, nearest first. */
function first<T>(layers: (Element | undefined)[], read: (element: Element) => T | undefined) {
  for (const layer of layers) {
    if (!layer) continue;

    const value = read(layer);

    if (value !== undefined) return value;
  }

  return undefined;
}

function fontOf(name: string | null | undefined, theme: Theme): string | undefined {
  if (!name) return undefined;
  if (name.startsWith('+mj')) return theme.major;
  if (name.startsWith('+mn')) return theme.minor;

  return name;
}

type TextStyle = {
  levelLayers: (level: number) => (Element | undefined)[];
  fontColor?: string;
  fontScale: number;
  spacingScale: number;
  title: boolean;
};

function readRun(
  run: Element,
  paragraphLayers: (Element | undefined)[],
  style: TextStyle,
  context: Context,
): TextRun {
  const properties = child(run, 'rPr');
  const defaults = paragraphLayers.map((layer) => child(layer, 'defRPr'));
  const layers = [properties, ...defaults];
  const size = first(layers, (layer) => numberAttribute(layer, 'sz'));
  const underline = first(layers, (layer) => layer.getAttribute('u') ?? undefined);
  const strike = first(layers, (layer) => layer.getAttribute('strike') ?? undefined);
  const baseline = first(layers, (layer) => numberAttribute(layer, 'baseline'));
  const color =
    first(layers, (layer) => colorIn(child(layer, 'solidFill'), context)) ?? style.fontColor;
  const font = fontOf(
    first(layers, (layer) => child(layer, 'latin')?.getAttribute('typeface') ?? undefined),
    context.theme,
  );

  return {
    text: run.localName === 'br' ? '\n' : (child(run, 't')?.textContent ?? ''),
    size: size === undefined ? undefined : (size / 100) * style.fontScale,
    bold: first(layers, (layer) => flag(layer, 'b')),
    italic: first(layers, (layer) => flag(layer, 'i')),
    underline: underline !== undefined && underline !== 'none' ? true : undefined,
    strike: strike !== undefined && strike !== 'noStrike' ? true : undefined,
    color,
    font: font ?? (style.title ? context.theme.major : context.theme.minor),
    baseline: baseline === undefined || baseline === 0 ? undefined : baseline > 0 ? 'super' : 'sub',
    link: child(properties, 'hlinkClick') ? true : undefined,
  };
}

function spacing(element: Element | undefined): number | undefined {
  const points = numberAttribute(child(element, 'spcPts'), 'val');

  if (points !== undefined) return points / 100;

  return undefined;
}

function readTextBody(
  body: Element | undefined,
  style: Omit<TextStyle, 'fontScale' | 'spacingScale'>,
  bodyLayers: (Element | undefined)[],
  context: Context,
): TextBody | undefined {
  if (!body) return undefined;

  const properties = [child(body, 'bodyPr'), ...bodyLayers];
  const autofit = first(properties, (layer) => child(layer, 'normAutofit'));
  const textStyle: TextStyle = {
    ...style,
    fontScale: (numberAttribute(autofit, 'fontScale') ?? 100_000) / 100_000,
    spacingScale: 1 - (numberAttribute(autofit, 'lnSpcReduction') ?? 0) / 100_000,
  };
  const own = levelsOf(child(body, 'lstStyle'));
  const counters: number[] = [];
  let previousNumbered: string | undefined;

  const paragraphs = children(body, 'p').map((paragraph): TextParagraph => {
    const pPr = child(paragraph, 'pPr');
    const level = clamp(numberAttribute(pPr, 'lvl') ?? 0, 0, 8);
    const layers = [pPr, own.get(level), ...textStyle.levelLayers(level)];
    const align = first(layers, (layer) => ALIGN[layer.getAttribute('algn') ?? '']) ?? 'left';
    const none = first(layers, (layer) =>
      child(layer, 'buNone')
        ? true
        : child(layer, 'buChar') || child(layer, 'buAutoNum')
          ? false
          : undefined,
    );
    const character = first(
      layers,
      (layer) => child(layer, 'buChar')?.getAttribute('char') ?? undefined,
    );
    const numbered = first(layers, (layer) => child(layer, 'buAutoNum'));
    const runs = children(paragraph)
      .filter(
        (item) => item.localName === 'r' || item.localName === 'br' || item.localName === 'fld',
      )
      .map((run) => readRun(run, layers, textStyle, context));
    const empty = runs.every((run) => run.text === '');
    let bullet: string | undefined;

    if (!none && !empty && numbered) {
      const scheme = numbered.getAttribute('type') ?? 'arabicPeriod';
      const start = numberAttribute(numbered, 'startAt') ?? 1;

      counters.length = level + 1;
      counters[level] =
        previousNumbered === scheme && counters[level] ? counters[level] + 1 : start;
      previousNumbered = scheme;
      bullet = autoNumber(scheme, counters[level]);
    } else if (!none && !empty && character) {
      bullet = character;
    }

    if (!numbered) previousNumbered = undefined;

    const lineHeight = first(layers, (layer) =>
      numberAttribute(child(layer, 'lnSpc', 'spcPct'), 'val'),
    );
    const endSize = numberAttribute(child(paragraph, 'endParaRPr'), 'sz');

    return {
      align,
      level,
      bullet,
      bulletColor: first(layers, (layer) => colorIn(child(layer, 'buClr'), context)),
      marginLeft: first(layers, (layer) => numberAttribute(layer, 'marL')) ?? 0,
      indent: first(layers, (layer) => numberAttribute(layer, 'indent')) ?? 0,
      lineHeight:
        lineHeight === undefined ? undefined : (lineHeight / 100_000) * textStyle.spacingScale,
      spaceBefore: first(layers, (layer) => spacing(child(layer, 'spcBef'))),
      spaceAfter: first(layers, (layer) => spacing(child(layer, 'spcAft'))),
      runs: runs.filter((run) => run.text !== ''),
      size: (() => {
        const points =
          endSize ?? first(layers, (layer) => numberAttribute(child(layer, 'defRPr'), 'sz'));

        return points === undefined ? undefined : (points / 100) * textStyle.fontScale;
      })(),
    };
  });

  if (paragraphs.every((paragraph) => paragraph.runs.length === 0)) {
    return undefined;
  }

  const bodyProperties = (name: string) =>
    first(properties, (layer) => numberAttribute(layer, name));
  const anchor = first(properties, (layer) => ANCHOR[layer.getAttribute('anchor') ?? '']);
  const vertical = first(properties, (layer) => {
    const value = layer.getAttribute('vert');

    return value ? value !== 'horz' : undefined;
  });

  return {
    anchor: anchor ?? (style.title ? 'middle' : 'top'),
    insets: [
      bodyProperties('lIns') ?? DEFAULT_INSETS[0],
      bodyProperties('tIns') ?? DEFAULT_INSETS[1],
      bodyProperties('rIns') ?? DEFAULT_INSETS[2],
      bodyProperties('bIns') ?? DEFAULT_INSETS[3],
    ],
    paragraphs,
    vertical: vertical || undefined,
    wrap: first(properties, (layer) => layer.getAttribute('wrap') ?? undefined) !== 'none',
  };
}

/* Shapes */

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

function schemeColor(context: Context, name: string, alpha = 1): string | undefined {
  const hex = schemeHex(context, name);
  const rgb = hex ? hexRgb(hex) : undefined;

  return rgb ? css({ rgb, alpha }) : undefined;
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
  /* PowerPoint's default table style, Medium Style 2 in the first accent color. */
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

export const RELATIONSHIPS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** The size PowerPoint gives a new 16:9 deck, in EMU, when the presentation doesn't say. */
export const DEFAULT_SLIDE_SIZE = { width: 9_144_000, height: 5_143_500 };

/** EMU in a point: font sizes are in hundredths of a point, positions in EMU. */
export const EMU_PER_POINT = 12_700;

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

export type Part = { path: string; xml: Document };

export type Theme = { colors: Map<string, string>; major?: string; minor?: string };

export type Context = {
  files: Record<string, Uint8Array>;
  theme: Theme;
  colorMap: Map<string, string>;
  rels: Map<string, string>;
};

export type Placeholder = { type: string; index?: string };

export type Defaults = {
  levels: Map<number, Element>;
  bodyProperties?: Element;
  style?: Element;
  box?: Box;
};

const parsed = new WeakMap<Uint8Array, Document | null>();

export function xmlOf(data: Uint8Array | undefined): Document | undefined {
  if (!data) return undefined;

  if (!parsed.has(data)) {
    const document = new DOMParser().parseFromString(utf8.decode(data), 'application/xml');

    parsed.set(data, document.getElementsByTagName('parsererror').length > 0 ? null : document);
  }

  return parsed.get(data) ?? undefined;
}

export function children(element: Element | undefined, name?: string): Element[] {
  if (!element) return [];

  return Array.from(element.children).filter((child) => !name || child.localName === name);
}

export function child(element: Element | undefined, ...path: string[]): Element | undefined {
  let current = element;

  for (const name of path) current = children(current, name)[0];

  return current;
}

export function descendant(
  element: Element | Document | undefined,
  name: string,
): Element | undefined {
  return element ? (element.getElementsByTagNameNS('*', name)[0] ?? undefined) : undefined;
}

export function numberAttribute(element: Element | undefined, name: string): number | undefined {
  const value = element?.getAttribute(name);

  if (value === null || value === undefined || value === '') return undefined;

  const number = Number(value);

  return Number.isFinite(number) ? number : undefined;
}

export function flag(element: Element | undefined, name: string): boolean | undefined {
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

export function relationships(
  files: Record<string, Uint8Array>,
  path: string,
): Map<string, Relationship> {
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

export function related(files: Record<string, Uint8Array>, path: string, type: string) {
  for (const { target, type: kind } of relationships(files, path).values()) {
    if (kind.endsWith(`/${type}`)) return target;
  }

  return undefined;
}

export const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));

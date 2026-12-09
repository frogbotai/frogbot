import { colorIn } from './pptx-color.js';
import {
  type Box,
  child,
  children,
  clamp,
  type Context,
  type Defaults,
  descendant,
  flag,
  type Insets,
  numberAttribute,
  type Placeholder,
  type TextBody,
  type TextParagraph,
  type TextRun,
  type Theme,
} from './pptx-model.js';

const DEFAULT_INSETS: Insets = [91_440, 45_720, 91_440, 45_720];

export function placeholderOf(shape: Element): Placeholder | undefined {
  const ph = descendant(child(shape, 'nvSpPr') ?? child(shape, 'nvPicPr') ?? shape, 'ph');

  if (!ph) return undefined;

  return { type: ph.getAttribute('type') ?? 'body', index: ph.getAttribute('idx') ?? undefined };
}

export const TITLE_TYPES = new Set(['title', 'ctrTitle']);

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

export function boxOf(transform: Element | undefined): Box | undefined {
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

export type Layers = {
  layout?: Element;
  master?: Element;
  masterStyles?: Element;
};

export function inherited(placeholder: Placeholder | undefined, layers: Layers): Defaults[] {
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

export function first<T>(
  layers: (Element | undefined)[],
  read: (element: Element) => T | undefined,
) {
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

export function readTextBody(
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

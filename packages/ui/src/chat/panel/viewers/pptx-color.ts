import {
  child,
  children,
  clamp,
  type Context,
  descendant,
  type Fill,
  numberAttribute,
  RELATIONSHIPS,
  type Theme,
  xmlOf,
} from './pptx-model.js';
import { imageType } from './pptx-parts.js';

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

function channels([r, g, b]: Rgb, change: (channel: number) => number): Rgb {
  return [change(r), change(g), change(b)];
}

function modify(rgb: Rgb, element: Element): { rgb: Rgb; alpha: number } {
  let color = rgb;
  let alpha = 1;

  for (const change of children(element)) {
    const value = (numberAttribute(change, 'val') ?? 0) / 100_000;

    if (change.localName === 'alpha') {
      alpha = clamp(value);
    } else if (change.localName === 'tint') {
      color = channels(color, (c) => c + (255 - c) * (1 - value));
    } else if (change.localName === 'shade') {
      color = channels(color, (c) => c * value);
    } else if (change.localName === 'lumMod' || change.localName === 'lumOff') {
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

export function colorIn(element: Element | undefined, context: Context, placeholder?: string) {
  return colorOf(
    children(element).find((item) => COLOR_ELEMENTS.has(item.localName)),
    context,
    placeholder,
  );
}

export function fillOf(properties: Element | undefined, context: Context, placeholder?: string) {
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

export function readTheme(files: Record<string, Uint8Array>, path: string | undefined): Theme {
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

export function colorMapOf(master: Document | undefined, layout: Document | undefined) {
  const map = new Map(Object.entries(DEFAULT_COLOR_MAP));
  const element = descendant(master, 'clrMap');

  for (const { name, value } of Array.from(element?.attributes ?? [])) map.set(name, value);

  const override = descendant(descendant(layout, 'clrMapOvr'), 'overrideClrMapping');

  for (const { name, value } of Array.from(override?.attributes ?? [])) map.set(name, value);

  return map;
}

export function schemeColor(context: Context, name: string, alpha = 1): string | undefined {
  const hex = schemeHex(context, name);
  const rgb = hex ? hexRgb(hex) : undefined;

  return rgb ? css({ rgb, alpha }) : undefined;
}

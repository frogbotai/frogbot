import { isRecord } from '../../../../lib/isRecord.js';
import { getFieldKind } from '../../../fields/kind.js';

/** A list's row height step, saved per user per view. */
export const ROW_HEIGHTS = ['compact', 'default', 'tall'] as const;

export type RowHeight = (typeof ROW_HEIGHTS)[number];

/** A view's row height: a named step or exact pixels. */
export type RowHeightValue = RowHeight | number;

/** Each named row height in pixels. */
export const ROW_HEIGHT_PX: Record<RowHeight, number> = { compact: 32, default: 36, tall: 56 };

/** The bounds a numeric `rowHeight` is clamped to, in pixels. */
export const ROW_HEIGHT_RANGE = { max: 128, min: 28 } as const;

/** Column widths in pixels, keyed by column accessor. */
export type ColumnWidths = Record<string, number>;

/** The phone list's layout, chosen per person per view. */
export type PhoneLayout = 'rows' | 'table';

/** The list grid's setup: the row height, and the widths people set and the type defaults. */
export type GridSettings = {
  /** Each active column's width from its field type. */
  defaultWidths: ColumnWidths;
  /** How the list shows below 768px: two-line rows, or the table scrolled sideways. */
  phoneLayout: PhoneLayout;
  rowHeight: RowHeightValue;
  /** The height the view starts at, from its `rowHeight`. */
  startHeight: RowHeightValue;
  /** The `useAsTitle` column, which takes spare width until someone resizes it. */
  titleColumn?: string;
  /** The widths people resized, which win over the defaults. */
  widths: ColumnWidths;
};

/** A resized column's bounds and the keyboard step, in pixels. */
export const COLUMN_WIDTH = { max: 800, min: 60, step: 16 } as const;

/** The title column's width: where it starts, the least, and the most it takes from spare room. */
export const TITLE_WIDTH = { default: 320, max: 480, min: 200 } as const;

const TYPE_WIDTHS: Record<string, number> = {
  checkbox: 72,
  date: 120,
  email: 200,
  number: 110,
  radio: 140,
  select: 140,
  text: 200,
  textarea: 240,
  ui: 224,
};

/** The parts of a field its default column width depends on. */
export type WidthField = {
  admin?: {
    custom?: { frogbot?: { cellTitle?: unknown; kind?: unknown } };
    date?: { pickerAppearance?: string };
  };
  hasMany?: boolean;
  maxLength?: number;
  name?: string;
  relationTo?: string | string[];
  type: string;
};

/**
 * A column's width when nobody has resized it, from its field's type: the title 320, ids,
 * autonumber keys and short key-like text 96, dates 120 (160 with a time), numbers 110, checkboxes 72, selects 140, people
 * 160, other relationships 180 (200 for many), long text 240, `ui` fields (row actions, room for two
 * small buttons) 224, image-only uploads (`cellTitle: false`) 96, and 160 for anything else.
 */
export function defaultColumnWidth(
  field: WidthField | undefined,
  { isTitle = false }: { isTitle?: boolean } = {},
): number {
  if (isTitle) return TITLE_WIDTH.default;
  if (!field) return 160;
  if (
    field.name === 'id' ||
    getFieldKind(field)?.type === 'autonumberKey' ||
    (field.type === 'text' && (field.maxLength ?? Infinity) <= 16)
  ) {
    return 96;
  }

  if (
    field.type === 'upload' &&
    !field.hasMany &&
    field.admin?.custom?.frogbot?.cellTitle === false
  ) {
    return 96;
  }

  if (field.type === 'relationship') {
    if (field.hasMany) return 200;

    return field.relationTo === 'users' ? 160 : 180;
  }

  if (field.type === 'date') {
    return field.admin?.date?.pickerAppearance === 'dayAndTime' ? 160 : 120;
  }

  return TYPE_WIDTHS[field.type] ?? 160;
}

/**
 * The title column's width once the list fills `available` pixels: the spare room goes to the
 * title, up to `TITLE_WIDTH.max`, unless someone resized it. The rest goes to a filler cell.
 */
export function fitTitleWidth({
  available,
  locked,
  title,
  used,
}: {
  available: number;
  locked: boolean;
  /** The title's width before fitting. */
  title: number;
  /** Every column's width, the title's included. */
  used: number;
}): number {
  const spare = available - used;

  if (locked || spare <= 0) return title;

  return Math.max(title, Math.min(TITLE_WIDTH.max, title + spare));
}

export function clampWidth(width: number): number {
  return Math.round(Math.min(COLUMN_WIDTH.max, Math.max(COLUMN_WIDTH.min, width)));
}

/**
 * The width that fits a column: its widest measured header or cell, rounded up and clamped like a
 * resize. With nothing measured it is the narrowest width.
 */
export function fitWidth(measures: number[]): number {
  return clampWidth(Math.ceil(Math.max(0, ...measures)));
}

function isRowHeight(value: unknown): value is RowHeight {
  return ROW_HEIGHTS.some((height) => height === value);
}

/** A view's `rowHeight` as the grid uses it: a named step, or pixels rounded and clamped. */
export function readRowHeight(value: unknown): RowHeightValue {
  if (isRowHeight(value)) return value;
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'default';

  return Math.round(Math.min(ROW_HEIGHT_RANGE.max, Math.max(ROW_HEIGHT_RANGE.min, value)));
}

/** A row height in pixels. */
export function rowHeightPx(height: RowHeightValue): number {
  return typeof height === 'number' ? height : ROW_HEIGHT_PX[height];
}

/**
 * Reads the grid setup from a stored view preference and the view's config. A stored named
 * height wins over the view's `rowHeight`. Stored widths that aren't finite numbers are dropped
 * and the rest are clamped.
 */
export function readGridSettings(
  preference: unknown,
  {
    defaultWidths = {},
    rowHeight,
    titleColumn,
  }: { defaultWidths?: ColumnWidths; rowHeight?: unknown; titleColumn?: string } = {},
): GridSettings {
  const value = isRecord(preference) ? preference : {};
  const widths = isRecord(value.widths) ? value.widths : {};
  const startHeight = readRowHeight(rowHeight);

  return {
    defaultWidths,
    phoneLayout: value.phoneLayout === 'table' ? 'table' : 'rows',
    rowHeight: isRowHeight(value.rowHeight) ? value.rowHeight : startHeight,
    startHeight,
    ...(titleColumn ? { titleColumn } : {}),
    widths: Object.fromEntries(
      Object.entries(widths).flatMap(([accessor, width]) =>
        typeof width === 'number' && Number.isFinite(width) ? [[accessor, clampWidth(width)]] : [],
      ),
    ),
  };
}

function cssString(value: string): string {
  return `"${value.replace(/["\\]/g, '\\$&').replace(/[\n\r<>]/g, (char) => `\\${char.charCodeAt(0).toString(16)} `)}"`;
}

/** The selection and drag-handle columns, which are never resized and never the title. */
export const CONTROL_COLUMNS = ['_select', '_dragHandle'];

/**
 * A header cell's column accessor. Payload's orderable table has no `data-column`, so it falls
 * back to the `heading-<accessor>` id, where dots may be written as `__`.
 */
export function headerAccessor(cell: HTMLTableCellElement): string {
  return cell.dataset.column ?? cell.id.replace(/^heading-/, '').replace(/__/g, '.');
}

/** Matches a column's header, body and summary cells by `data-column`, `heading-` id or `cell-` class. */
export function columnSelector(accessor: string): string {
  const names = [...new Set([accessor, accessor.replace(/\./g, '__')])];

  return [
    `[data-column=${cssString(accessor)}]`,
    ...names.flatMap((name) => [
      `[id=${cssString(`heading-${name}`)}]`,
      `[class~=${cssString(`cell-${name}`)}]`,
    ]),
  ].join(',');
}

/**
 * The stylesheet that sizes every resized column: header, body and summary cells of each table
 * in the list share one rule, in `@layer frogbot` so app CSS wins. Cells are matched by Payload's
 * `data-column`, `heading-` id and `cell-` class, so the plain and the orderable table both work.
 * The first rule keeps a cell scrolled into view by focus or a click beside the sticky title, not
 * under it, `sticky` pixels in, for the list whose `data-list-grid` is `grid`.
 */
export function columnWidthsCss(widths: ColumnWidths, sticky: number, grid: string): string {
  const rules = Object.entries(widths).map(
    ([accessor, width]) =>
      `.fb-list-grid :is(${columnSelector(accessor)}){width:${width}px;min-width:${width}px;max-width:${width}px}`,
  );

  const scroller = `[data-list-grid=${cssString(grid)}] .table{scroll-padding-inline-start:${sticky}px}`;

  return `@layer frogbot{${scroller}${rules.join('')}}`;
}

/**
 * Changes the sizes in a `columnWidthsCss` stylesheet that already has a rule for each column of
 * `widths`, in the same order. New text makes the browser restyle the whole page; a changed rule
 * restyles only its column. False, with nothing changed, when the sheet doesn't hold those rules.
 */
export function updateColumnWidths(
  sheet: CSSStyleSheet | null | undefined,
  widths: ColumnWidths,
  sticky: number,
): boolean {
  const layer = sheet?.cssRules[0];
  const rules =
    layer && 'cssRules' in layer
      ? Array.from(layer.cssRules as Iterable<{ style?: CSSStyleDeclaration }>)
      : [];

  const edits = [sticky, ...Object.values(widths)].map((size, i) => ({
    properties: i === 0 ? ['scroll-padding-inline-start'] : ['width', 'min-width', 'max-width'],
    size: `${size}px`,
    style: rules[i]?.style,
  }));

  const matches = edits.every(({ properties, style }) =>
    properties.every((property) => style?.getPropertyValue(property)),
  );

  if (!matches || rules.length !== edits.length) return false;

  for (const { properties, size, style } of edits) {
    for (const property of properties) {
      if (style?.getPropertyValue(property) !== size) style?.setProperty(property, size);
    }
  }

  return true;
}

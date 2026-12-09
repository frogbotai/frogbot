import { getPath } from '../cells.js';

/** A field a timeline bar's tooltip lists, with what it takes to read its value as text. */
export type TooltipField = {
  /** A date field, shown as a date. */
  date?: boolean;
  label: string;
  /** A select or radio field's option labels, by value. */
  options?: Record<string, string>;
  path: string;
  /** A relationship or upload's related title field. */
  titleField?: string;
};

function toText(
  value: unknown,
  field: TooltipField,
  formatDate: (value: string) => string,
): string {
  if (value === undefined || value === null || value === '') return '';
  if (Array.isArray(value)) {
    return value
      .map((item) => toText(item, field, formatDate))
      .filter(Boolean)
      .join(', ');
  }

  if (typeof value === 'object') {
    const related = value as Record<string, unknown>;

    return String(related[field.titleField ?? 'id'] ?? related.id ?? '');
  }

  if (field.date && typeof value === 'string') return formatDate(value);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';

  return field.options?.[String(value)] ?? String(value);
}

/** A bar's tooltip: its title, then one `Label: value` line per field that has a value. */
export function getBarTooltip({
  fields,
  formatDate,
  row,
  title,
}: {
  fields: TooltipField[];
  formatDate: (value: string) => string;
  row: Record<string, unknown>;
  title: string;
}): string {
  return [
    title,
    ...fields.flatMap((field) => {
      const text = toText(getPath(row, field.path), field, formatDate);

      return text ? [`${field.label}: ${text}`] : [];
    }),
  ].join('\n');
}

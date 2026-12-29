export type Row = Record<string, unknown>;

const formulaStart = /^(?:\s*[=+\-@＝＋－＠]|[\t\r\n])/u;

/** Encodes one CSV cell the way the engine does, with spreadsheet formulas in text escaped. */
export function encodeCell(value: unknown): string {
  const text = cellText(value);

  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function cellText(value: unknown): string {
  if (typeof value === 'string') return formulaStart.test(value) ? `'${value}` : value;

  if (typeof value === 'boolean') return value ? '1' : '';

  if (value instanceof Date) return String(value.getTime());

  if (typeof value === 'object' && value !== null) return JSON.stringify(value) ?? '';

  return value === undefined || value === null ? '' : String(value);
}

/** Undoes `encodeCell`'s formula escape on a column name read back from the engine's file. */
export function decodeText(text: string): string {
  return text.startsWith("'") && formulaStart.test(text.slice(1)) ? text.slice(1) : text;
}

type MergeColumnsProps = { dataColumns: Set<string>; schemaColumns: string[] };

/**
 * Orders CSV columns the way the engine does: the schema's columns first, with each column that
 * only the rows have placed after the one it belongs to.
 */
export function mergeColumns({ dataColumns, schemaColumns }: MergeColumnsProps): string[] {
  const merged = [...schemaColumns];
  const known = new Set(schemaColumns);
  const derived = new Map<string, number>();

  for (const column of dataColumns) {
    if (known.has(column)) continue;

    known.add(column);

    const parent = schemaColumns.find(
      (name) => column.startsWith(`${name}_`) && !/^\d/.test(column.slice(name.length + 1)),
    );

    if (parent !== undefined) {
      const count = (derived.get(parent) ?? 0) + 1;

      merged.splice(merged.indexOf(parent) + count, 0, column);
      derived.set(parent, count);
      continue;
    }

    const [, base, index, suffix = ''] = /^(.+?)_(\d+)(_.*)?$/.exec(column) ?? [];
    const previous = base ? merged.indexOf(`${base}_${Number(index) - 1}${suffix}`) : -1;
    const createdAt = merged.indexOf('createdAt');

    if (previous !== -1) merged.splice(previous + 1, 0, column);
    else merged.splice(createdAt === -1 ? merged.length : createdAt, 0, column);
  }

  return merged.filter((column) => !derived.has(column) || dataColumns.has(column));
}

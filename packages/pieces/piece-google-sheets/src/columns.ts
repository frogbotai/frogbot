import type { z } from 'zod';

import type { cell, rowValues } from './schemas.js';

export function columnLabel(index: number): string {
  if (!Number.isInteger(index) || index < 0 || index >= 18278) {
    throw new Error('Column index must be between 0 and 18277.');
  }

  let label = '';

  for (let value = index; value >= 0; value = Math.floor(value / 26) - 1) {
    label = String.fromCharCode(65 + (value % 26)) + label;
  }

  return label;
}

export function columnIndex(label: string): number {
  if (!/^[A-Z]{1,3}$/.test(label)) throw new Error(`Invalid column label '${label}'.`);

  return [...label].reduce((index, char) => index * 26 + char.charCodeAt(0) - 64, 0) - 1;
}

export function sheetRange(title: string, range?: string) {
  return `'${title.replaceAll("'", "''")}'${range ? `!${range}` : ''}`;
}

export function cells(values: z.output<typeof rowValues>, updating = false) {
  let ordered: z.output<typeof cell>[];
  if (Array.isArray(values)) ordered = values;
  else {
    const entries = Object.entries(values).map(
      ([key, value]) => [columnIndex(key), value] as const,
    );

    ordered = Array.from({ length: Math.max(...entries.map(([index]) => index)) + 1 }, () => null);

    for (const [index, value] of entries) ordered[index] = value;
  }

  return ordered.map((value) => {
    if (value == null || value === '') return updating ? null : '';

    return typeof value === 'object'
      ? JSON.stringify(value, null, updating ? 2 : undefined)
      : value;
  });
}

export type SortRow = {
  direction: 'asc' | 'desc';
  field: string;
};

export function isOrderField(field: string): boolean {
  return field.startsWith('_order');
}

export function parseSort(sort?: string | string[]): SortRow[] {
  return (Array.isArray(sort) ? sort.join(',') : (sort ?? ''))
    .split(',')
    .filter(Boolean)
    .map((value) => ({
      direction: value.startsWith('-') ? 'desc' : 'asc',
      field: value.replace(/^-/, ''),
    }));
}

export function serializeSort(rows: SortRow[]): string {
  return rows.map(({ direction, field }) => `${direction === 'desc' ? '-' : ''}${field}`).join(',');
}

export function syncSortRows(rows: SortRow[], sort?: string | string[]): SortRow[] {
  const nextRows = parseSort(sort);

  return serializeSort(rows.filter(({ field }) => field)) === serializeSort(nextRows)
    ? rows
    : [...nextRows, ...rows.filter(({ field }) => !field)];
}

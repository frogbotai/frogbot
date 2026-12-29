import { describe, expect, it } from 'vitest';

import {
  isOrderField,
  parseSort,
  serializeSort,
  syncSortRows,
} from '../../../../../packages/ui/src/admin/views/controls/sort.js';

describe('view sort', () => {
  it('identifies hidden order fields for sort-option filtering', () => {
    expect(isOrderField('_order')).toBe(true);
    expect(isOrderField('_order_by_stage')).toBe(true);
    expect(isOrderField('priority')).toBe(false);
  });

  it('parses and serializes sort rows', () => {
    const rows = [
      { direction: 'asc' as const, field: 'stage' },
      { direction: 'desc' as const, field: 'priority' },
    ];

    expect(parseSort('stage,-priority')).toEqual(rows);
    expect(parseSort(['stage', '-priority'])).toEqual(rows);
    expect(parseSort('')).toEqual([]);
    expect(serializeSort(rows)).toBe('stage,-priority');
  });

  it('synchronizes external sort while preserving unsaved empty rows', () => {
    const empty = { direction: 'asc' as const, field: '' };
    const rows = [{ direction: 'asc' as const, field: 'stage' }, empty];

    expect(syncSortRows(rows, 'stage')).toBe(rows);
    expect(syncSortRows(rows, '-priority')).toEqual([
      { direction: 'desc', field: 'priority' },
      empty,
    ]);
  });
});

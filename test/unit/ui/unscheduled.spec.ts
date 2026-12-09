import { describe, expect, it } from 'vitest';

import {
  groupTrayRows,
  trayLabel,
  unscheduledWhere,
} from '../../../packages/ui/src/admin/views/unscheduled/unscheduled.js';

describe('unscheduled tray (116, 308)', () => {
  it('counts records with no start, and no end when the view has one', () => {
    expect(unscheduledWhere({ start: 'startDate' })).toEqual({
      or: [{ startDate: { exists: false } }, { startDate: { equals: null } }],
    });

    expect(unscheduledWhere({ end: 'dueDate', start: 'startDate' })).toEqual({
      and: [
        { or: [{ startDate: { exists: false } }, { startDate: { equals: null } }] },
        { or: [{ dueDate: { exists: false } }, { dueDate: { equals: null } }] },
      ],
    });
  });

  it('labels the button "Unscheduled (N)", hides it at zero and caps it at 99+', () => {
    expect(trayLabel(0)).toBeUndefined();
    expect(trayLabel(undefined)).toBeUndefined();
    expect(trayLabel(3)).toBe('Unscheduled (3)');
    expect(trayLabel(99)).toBe('Unscheduled (99)');
    expect(trayLabel(100)).toBe('Unscheduled (99+)');
  });

  it('groups rows by band in band order, five each until a group is opened', () => {
    const rows = [
      ...Array.from({ length: 7 }, (_, index) => ({ band: 'web', id: `w${index}` })),
      { band: 'mobile', id: 'm1' },
      { band: '', id: 'n1' },
    ];

    const groups = [
      { key: 'mobile', label: 'Mobile' },
      { key: 'web', label: 'Website' },
    ];

    const closed = groupTrayRows({ groupOf: (row) => row.band, groups, open: [], rows });

    expect(closed.map(({ hidden, key, rows: shown }) => [key, shown.length, hidden])).toEqual([
      ['mobile', 1, 0],
      ['web', 5, 2],
      ['', 1, 0],
    ]);

    const opened = groupTrayRows({ groupOf: (row) => row.band, groups, open: ['web'], rows });

    expect(opened[1]).toMatchObject({ hidden: 0, key: 'web' });
    expect(opened[1].rows).toHaveLength(7);
  });
});

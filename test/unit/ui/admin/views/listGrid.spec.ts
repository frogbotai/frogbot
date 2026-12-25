import { describe, expect, it, vi } from 'vitest';

import { autonumberKeyField } from '../../../../../packages/frogbot/src/fields/baseFields/autonumber/key.js';
import {
  dateValue,
  parseDateInput,
  readDay,
} from '../../../../../packages/ui/src/admin/views/List/cellEdit/dateInput.js';
import {
  clampWidth,
  columnWidthsCss,
  defaultColumnWidth,
  fitTitleWidth,
  fitWidth,
  readGridSettings,
  type WidthField,
} from '../../../../../packages/ui/src/admin/views/List/grid/grid.js';
import {
  applyPreferencePatch,
  PATCH_PREFERENCE,
  patchPreference,
} from '../../../../../packages/ui/src/admin/views/preferences.js';

describe('list grid settings', () => {
  it('clamps a column width to 60 to 800 pixels, rounded', () => {
    expect(clampWidth(12)).toBe(60);
    expect(clampWidth(60)).toBe(60);
    expect(clampWidth(240.6)).toBe(241);
    expect(clampWidth(800)).toBe(800);
    expect(clampWidth(5000)).toBe(800);
  });

  it('fits a column to its widest header or cell, rounded up and clamped to 60 to 800', () => {
    expect(fitWidth([120.2, 96, 180.4])).toBe(181);
    expect(fitWidth([140])).toBe(140);
    expect(fitWidth([30, 12])).toBe(60);
    expect(fitWidth([90, 2400])).toBe(800);
    expect(fitWidth([])).toBe(60);
  });

  it('reads saved widths, dropping values that are not finite numbers and clamping the rest', () => {
    expect(
      readGridSettings({
        widths: {
          name: 320,
          amount: 20,
          stage: 'wide',
          owner: Number.NaN,
          closeDate: Number.POSITIVE_INFINITY,
          gone: 200,
        },
      }).widths,
    ).toEqual({ amount: 60, gone: 200, name: 320 });
  });

  it('reads no widths from a missing or malformed preference', () => {
    const empty = {
      defaultWidths: {},
      phoneLayout: 'rows',
      rowHeight: 'default',
      startHeight: 'default',
      widths: {},
    };

    expect(readGridSettings(undefined)).toEqual(empty);
    expect(readGridSettings({ widths: [200] })).toEqual(empty);
  });

  it('reads phones as two-line rows unless the person saved the table', () => {
    expect(readGridSettings(undefined).phoneLayout).toBe('rows');
    expect(readGridSettings({ phoneLayout: 'table' }).phoneLayout).toBe('table');
    expect(readGridSettings({ phoneLayout: 'cards' }).phoneLayout).toBe('rows');
  });

  it('reads the saved row height, and an unknown one as the view starting height', () => {
    expect(readGridSettings({ rowHeight: 'compact' }).rowHeight).toBe('compact');
    expect(readGridSettings({ rowHeight: 'tall' }).rowHeight).toBe('tall');
    expect(readGridSettings({ rowHeight: 'extra-tall' }).rowHeight).toBe('default');
    expect(readGridSettings({ rowHeight: 3 }).rowHeight).toBe('default');
    expect(readGridSettings({ rowHeight: 3 }, { rowHeight: 'tall' }).rowHeight).toBe('tall');
    expect(readGridSettings({ rowHeight: 'compact' }, { rowHeight: 44 }).rowHeight).toBe('compact');
  });

  it('starts at the view rowHeight: each name, and pixels rounded and clamped to 28 to 128', () => {
    const start = (rowHeight: unknown) => readGridSettings(undefined, { rowHeight }).startHeight;

    expect(start(undefined)).toBe('default');
    expect(start('compact')).toBe('compact');
    expect(start('default')).toBe('default');
    expect(start('tall')).toBe('tall');
    expect(start(44)).toBe(44);
    expect(start(44.6)).toBe(45);
    expect(start(10)).toBe(28);
    expect(start(500)).toBe(128);
    expect(start('huge')).toBe('default');
    expect(readGridSettings(undefined, { rowHeight: 44 }).rowHeight).toBe(44);
  });

  it('keeps type default widths apart from resized ones', () => {
    expect(
      readGridSettings(
        { widths: { title: 400 } },
        { defaultWidths: { status: 140, title: 320 }, titleColumn: 'title' },
      ),
    ).toMatchObject({
      defaultWidths: { status: 140, title: 320 },
      titleColumn: 'title',
      widths: { title: 400 },
    });
  });

  it('sizes each resized column in one rule for every table kind, in the frogbot layer', () => {
    expect(columnWidthsCss({ name: 240, 'company.name': 120 })).toBe(
      '@layer frogbot{' +
        '.fb-list-grid :is([data-column="name"],[id="heading-name"],[class~="cell-name"])' +
        '{width:240px;min-width:240px;max-width:240px}' +
        '.fb-list-grid :is([data-column="company.name"],' +
        '[id="heading-company.name"],[class~="cell-company.name"],' +
        '[id="heading-company__name"],[class~="cell-company__name"])' +
        '{width:120px;min-width:120px;max-width:120px}' +
        '}',
    );
    expect(columnWidthsCss({})).toBe('');
  });

  it('escapes accessors so they cannot leave the selector or the style element', () => {
    const css = columnWidthsCss({ 'a"]{}</style><b': 100 });

    expect(css).not.toContain('</style>');
    expect(css).toContain('[data-column="a\\"]{}\\3c /style\\3e \\3c b"]');
  });
});

describe('column widths by field type', () => {
  it('gives each field type its default width', () => {
    expect(defaultColumnWidth({ type: 'text' }, { isTitle: true })).toBe(320);
    expect(defaultColumnWidth({ type: 'text' })).toBe(200);
    expect(defaultColumnWidth({ maxLength: 12, type: 'text' })).toBe(96);
    expect(defaultColumnWidth({ name: 'id', type: 'number' })).toBe(96);
    expect(defaultColumnWidth({ type: 'textarea' })).toBe(240);
    expect(defaultColumnWidth({ type: 'ui' })).toBe(224);
    expect(defaultColumnWidth({ type: 'select' })).toBe(140);
    expect(defaultColumnWidth({ type: 'radio' })).toBe(140);
    expect(defaultColumnWidth({ relationTo: 'deals', type: 'relationship' })).toBe(180);
    expect(defaultColumnWidth({ relationTo: 'users', type: 'relationship' })).toBe(160);
    expect(defaultColumnWidth({ hasMany: true, relationTo: 'tags', type: 'relationship' })).toBe(
      200,
    );
    expect(defaultColumnWidth({ type: 'date' })).toBe(120);
    expect(defaultColumnWidth({ relationTo: 'media', type: 'upload' })).toBe(160);
    expect(
      defaultColumnWidth({
        admin: { custom: { frogbot: { cellTitle: false } } },
        relationTo: 'media',
        type: 'upload',
      }),
    ).toBe(96);
    expect(
      defaultColumnWidth({ admin: { date: { pickerAppearance: 'dayAndTime' } }, type: 'date' }),
    ).toBe(160);
    expect(defaultColumnWidth({ type: 'number' })).toBe(110);
    expect(defaultColumnWidth({ type: 'checkbox' })).toBe(72);
    expect(defaultColumnWidth({ type: 'email' })).toBe(200);
    expect(defaultColumnWidth({ type: 'json' })).toBe(160);
    expect(defaultColumnWidth(undefined)).toBe(160);
  });

  it('gives an autonumber key the short key-like width', () => {
    const key = autonumberKeyField({ name: 'key', number: 'number', prefix: 'project.prefix' });

    expect(defaultColumnWidth(key as WidthField)).toBe(96);
  });

  it('gives the title the spare room up to 480 pixels, unless someone resized it', () => {
    expect(fitTitleWidth({ available: 1600, locked: false, title: 320, used: 1136 })).toBe(480);
    expect(fitTitleWidth({ available: 1200, locked: false, title: 320, used: 1136 })).toBe(384);
    expect(fitTitleWidth({ available: 1000, locked: false, title: 320, used: 1136 })).toBe(320);
    expect(fitTitleWidth({ available: 1600, locked: true, title: 300, used: 1116 })).toBe(300);
    expect(fitTitleWidth({ available: 1600, locked: false, title: 520, used: 1136 })).toBe(520);
  });
});

describe('typed dates', () => {
  const now = new Date(2026, 11, 8, 15, 30);
  const day = (text: string) => {
    const date = parseDateInput(text, now);

    return date && [date.getFullYear(), date.getMonth() + 1, date.getDate()];
  };

  it('reads words, offsets, month and day in either order, and ISO days', () => {
    expect(day('today')).toEqual([2026, 12, 8]);
    expect(day('Tomorrow')).toEqual([2026, 12, 9]);
    expect(day('yesterday')).toEqual([2026, 12, 7]);
    expect(day('+3')).toEqual([2026, 12, 11]);
    expect(day('-10')).toEqual([2026, 11, 28]);
    expect(day('dec 12')).toEqual([2026, 12, 12]);
    expect(day('12 December')).toEqual([2026, 12, 12]);
    expect(day('jan 5 2027')).toEqual([2027, 1, 5]);
    expect(day('2027-02-28')).toEqual([2027, 2, 28]);
  });

  it('reads nonsense and impossible days as nothing', () => {
    expect(day('soon')).toBeUndefined();
    expect(day('feb 30')).toBeUndefined();
    expect(day('2027-13-01')).toBeUndefined();
    expect(day('')).toBeUndefined();
  });

  it('reads words that only start like a month as nothing', () => {
    for (const text of ['junk 5', 'decide 9', 'marshmallow 3', 'mayday 1', '5 octopus']) {
      expect(day(text), text).toBeUndefined();
    }

    expect(day('sept 3')).toEqual([2026, 9, 3]);
  });

  it('stores day-only dates at noon UTC and reads them back by their date', () => {
    expect(dateValue(new Date(2026, 11, 12))).toBe('2026-12-12T12:00:00.000Z');
    expect(readDay('2026-12-12T12:00:00.000Z', { dayOnly: true })?.getDate()).toBe(12);
    expect(readDay(null, { dayOnly: true })).toBeUndefined();
  });
});

describe('preference patch', () => {
  const stored = {
    columns: [{ accessor: 'name', active: true }],
    groupBy: 'stage',
    limit: 25,
    sort: '-amount',
    summary: { amount: 'avg' },
    where: { stage: { equals: 'lead' } },
    widths: { name: 200 },
  };

  it('changes only the patched key and keeps the setup and other choices', () => {
    expect(applyPreferencePatch(stored, { widths: { name: 320 } })).toEqual({
      ...stored,
      widths: { name: 320 },
    });
    expect(applyPreferencePatch(stored, { rowHeight: 'tall' })).toEqual({
      ...stored,
      rowHeight: 'tall',
    });
  });

  it('removes a key patched to undefined or null', () => {
    const { summary: _summary, ...rest } = stored;

    expect(applyPreferencePatch(stored, { summary: undefined })).toEqual(rest);
    expect(applyPreferencePatch(stored, { summary: null })).toEqual(rest);
  });

  it('starts from an empty value when nothing usable is stored', () => {
    expect(applyPreferencePatch(undefined, { rowHeight: 'compact' })).toEqual({
      rowHeight: 'compact',
    });
    expect(applyPreferencePatch([1], { rowHeight: 'compact' })).toEqual({ rowHeight: 'compact' });
  });
});

describe('patchPreference', () => {
  it('sends the patch to the server to merge, removed keys as null, and never reads first', async () => {
    const fetch = vi.fn();
    const serverFunction = vi.fn(() => Promise.resolve());

    vi.stubGlobal('fetch', fetch);

    await patchPreference({
      key: 'collection-deals-view-list',
      patch: { rowHeight: undefined, widths: { company: 240 } },
      serverFunction,
    });

    vi.unstubAllGlobals();

    expect(fetch).not.toHaveBeenCalled();
    expect(serverFunction).toHaveBeenCalledWith({
      name: PATCH_PREFERENCE,
      args: {
        key: 'collection-deals-view-list',
        patch: { rowHeight: null, widths: { company: 240 } },
      },
    });
  });

  it('sends one patch per key at a time, in order, even after one fails', async () => {
    const order: string[] = [];
    let fail: (error: Error) => void = () => {};

    const serverFunction = vi.fn(({ args }: { args: Record<string, unknown> }) => {
      const { patch } = args as { patch: Record<string, unknown> };

      order.push(Object.keys(patch).join());

      return order.length === 1 ? new Promise((_, reject) => (fail = reject)) : Promise.resolve();
    });

    const first = patchPreference({ key: 'k', patch: { widths: {} }, serverFunction });
    const second = patchPreference({ key: 'k', patch: { rowHeight: 'tall' }, serverFunction });

    await Promise.resolve();

    expect(order).toEqual(['widths']);

    fail(new Error('offline'));

    await expect(first).rejects.toThrow('offline');

    await second;

    expect(order).toEqual(['widths', 'rowHeight']);
  });
});

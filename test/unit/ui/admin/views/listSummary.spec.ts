import { enUS } from 'date-fns/locale/en-US';
import type { ClientField } from 'payload';
import { describe, expect, it } from 'vitest';

import {
  buildSubtotalRequest,
  buildSummaryRequest,
  formatSummary,
  getSummaryLabel,
  readSubtotals,
  readSummaryChoices,
  resolveSummary,
  type SummaryColumn,
} from '../../../../../packages/ui/src/admin/views/List/summary/summary.js';

type I18nClient = Parameters<typeof formatSummary>[0]['i18n'];

const number: SummaryColumn = { kind: 'number', operations: ['count', 'sum', 'avg', 'min', 'max'] };
const date: SummaryColumn = { kind: 'date', operations: ['count', 'min', 'max'] };
const other: SummaryColumn = { kind: 'other', operations: ['count'] };

const i18n = { language: 'en', dateFNS: enUS, t: (key: string) => key } as unknown as I18nClient;

const money = {
  name: 'amount',
  type: 'number',
  admin: { custom: { frogbot: { kind: { type: 'money', currency: 'EUR', precision: 'auto' } } } },
} as unknown as ClientField;

const percent = {
  name: 'odds',
  type: 'number',
  admin: { custom: { frogbot: { kind: { type: 'percent', precision: 1 } } } },
} as unknown as ClientField;

const duration = {
  name: 'estimate',
  type: 'number',
  admin: { custom: { frogbot: { kind: { type: 'duration', format: 'h:mm' } } } },
} as unknown as ClientField;

describe('list summary', () => {
  it('reads only well-formed saved choices from the view preference', () => {
    expect(
      readSummaryChoices({
        columns: [],
        summary: { amount: 'avg', name: 'none', bad: 'median', worse: 3 },
      }),
    ).toEqual({ amount: 'avg', name: 'none' });

    expect(readSummaryChoices(undefined)).toEqual({});
    expect(readSummaryChoices({ summary: ['amount'] })).toEqual({});
  });

  it('prefers the saved choice, falls back to the config default, and drops what a column refuses', () => {
    expect(
      resolveSummary({
        columns: { amount: number, closedAt: date, name: other, stage: other },
        defaults: { amount: 'sum', name: 'count', closedAt: 'max' },
        saved: { amount: 'avg', name: 'none', stage: 'sum' },
      }),
    ).toEqual({ amount: 'avg', closedAt: 'max' });
  });

  it('applies the view default to a column named like an Object.prototype key', () => {
    expect(
      resolveSummary({
        columns: { constructor: other, toString: other, valueOf: number },
        defaults: { constructor: 'count', toString: 'count', valueOf: 'sum' } as const,
        saved: readSummaryChoices({ summary: {} }),
      }),
    ).toEqual({ constructor: 'count', toString: 'count', valueOf: 'sum' });
  });

  it('falls back to the view default when a saved choice no longer fits the column', () => {
    expect(
      resolveSummary({
        columns: { closedAt: date },
        defaults: { closedAt: 'max' },
        saved: readSummaryChoices({ summary: { closedAt: 'sum' } }),
      }),
    ).toEqual({ closedAt: 'max' });
  });

  it('leaves out columns the server did not resolve, such as a field with access.read', () => {
    expect(
      resolveSummary({ columns: { amount: number }, defaults: { margin: 'sum' }, saved: {} }),
    ).toEqual({});
  });

  it('builds one draft request for the visible columns, with the list where', () => {
    const where = { stage: { equals: 'won' } };

    expect(
      buildSummaryRequest({
        paths: ['name', 'amount', 'closedAt'],
        summary: { name: 'count', amount: 'sum', closedAt: 'min', hidden: 'count' },
        where,
      }),
    ).toEqual({
      draft: true,
      values: { name: { count: true }, amount: { sum: 'amount' }, closedAt: { min: 'closedAt' } },
      where,
    });
  });

  it('leaves a column named like an Object.prototype key out when it has no total', () => {
    expect(
      buildSummaryRequest({ paths: ['toString', 'amount'], summary: { amount: 'sum' }, where: {} }),
    ).toEqual({ draft: true, values: { amount: { sum: 'amount' } } });
  });

  it('sends the content locale when there is one', () => {
    expect(
      buildSummaryRequest({ locale: 'fr', paths: ['name'], summary: { name: 'count' }, where: {} }),
    ).toEqual({ draft: true, locale: 'fr', values: { name: { count: true } } });
  });

  it('sends no request when no visible column has a total, and no empty where', () => {
    expect(buildSummaryRequest({ paths: ['name'], summary: {}, where: undefined })).toBeUndefined();

    expect(buildSummaryRequest({ paths: ['name'], summary: { name: 'count' }, where: {} })).toEqual(
      { draft: true, values: { name: { count: true } } },
    );
  });

  it('labels date extremes Earliest and Latest', () => {
    expect(getSummaryLabel('min', 'date')).toBe('Earliest');
    expect(getSummaryLabel('max', 'date')).toBe('Latest');
    expect(getSummaryLabel('min', 'number')).toBe('Min');
    expect(getSummaryLabel('avg', 'number')).toBe('Average');
  });

  describe('formatting', () => {
    const format = (args: Partial<Parameters<typeof formatSummary>[0]>) =>
      formatSummary({
        dates: {
          dateFormat: 'yyyy-MM-dd',
          locale: 'en',
          now: new Date('2026-06-15T12:00:00.000Z'),
          timeZone: 'UTC',
        },
        i18n,
        kind: 'number',
        operation: 'sum',
        value: null,
        ...args,
      });

    it('renders nothing for no value and 0 as 0', () => {
      expect(format({ value: null })).toBe('');
      expect(format({ value: undefined, operation: 'avg' })).toBe('');
      expect(format({ value: 0 })).toBe('0');
      expect(format({ value: 0, operation: 'count' })).toBe('0');
    });

    it('formats counts and plain numbers in the admin language', () => {
      expect(format({ value: 12345, operation: 'count', field: money })).toBe('12,345');
      expect(format({ value: 1234.5 })).toBe('1,234.5');
      expect(format({ value: 1234.5, i18n: { ...i18n, language: 'de' } })).toBe('1.234,5');
    });

    it("uses the money and percent cells' formatters with the field's currency and precision", () => {
      expect(format({ value: 1500, field: money })).toBe('€1,500.00');
      expect(format({ value: 1000 / 3, operation: 'avg', field: money })).toBe('€333.33');
      expect(format({ value: 0.4567, operation: 'avg', field: percent })).toBe('45.7%');
    });

    it("writes a duration total in the duration cells' format, not as seconds", () => {
      expect(format({ value: 27000, field: duration })).toBe('7:30');
      expect(format({ value: 5400, operation: 'avg', field: duration })).toBe('1:30');
      expect(format({ value: 3, operation: 'count', field: duration })).toBe('3');
    });

    it("formats date extremes with the field's display format, else the app's", () => {
      const closedAt = {
        name: 'closedAt',
        type: 'date',
        admin: { date: { displayFormat: 'dd/MM/yyyy' } },
      } as unknown as ClientField;

      expect(
        format({
          kind: 'date',
          operation: 'max',
          value: '2026-01-05T12:00:00.000Z',
          field: closedAt,
        }),
      ).toBe('05/01/2026');

      expect(format({ kind: 'date', operation: 'min', value: '2026-01-05T12:00:00.000Z' })).toBe(
        '2026-01-05',
      );
    });
  });

  describe('group subtotals', () => {
    it("keys each group's totals like the list's groups, with no value as its own group", () => {
      const read = readSubtotals(
        [
          { group: { stage: 'won' }, values: { 'v:amount': 30 } },
          { group: { stage: null }, values: { 'v:amount': 5 } },
        ],
        'stage',
      );

      expect(read?.tooMany).toBe(false);
      expect(read?.byGroup.get('string:won')).toEqual({ amount: 30 });
      expect(read?.byGroup.get('null')).toEqual({ amount: 5 });
    });

    it('names grouped values so a total of the group field itself is allowed', () => {
      const request = buildSubtotalRequest(
        { draft: true, values: { amount: { sum: 'amount' }, stage: { count: true } } },
        'stage',
      );

      expect(request).toEqual({
        draft: true,
        groupBy: 'stage',
        limit: 51,
        values: { 'v:amount': { sum: 'amount' }, 'v:stage': { count: true } },
      });

      expect(
        readSubtotals(
          [{ group: { stage: 'won' }, values: { 'v:stage': 3 } }],
          'stage',
        )?.byGroup.get('string:won'),
      ).toEqual({ stage: 3 });
    });

    it('marks more than 50 groups as too many to total', () => {
      const rows = Array.from({ length: 51 }, (_, index) => ({
        group: { stage: `s${index}` },
        values: {},
      }));

      expect(readSubtotals(rows, 'stage')?.tooMany).toBe(true);
      expect(readSubtotals(undefined, 'stage')).toBeUndefined();
    });
  });
});

import { describe, expect, it } from 'vitest';

import { applyPreferencePatch } from '../../../../../packages/ui/src/admin/views/preferences.js';
import {
  configBase,
  dropStale,
  fingerprint,
  isAdjusted,
  stableJson,
  staleKeys,
  stampBase,
  viewConfigValues,
} from '../../../../../packages/ui/src/admin/views/viewBase.js';

const view = { defaultFields: ['title', 'status'], groupBy: 'status', rowHeight: 'default' };
const config = viewConfigValues(view, { defaultLimit: 50, defaultSort: 'title' });
const base = configBase(config);

describe('view config fingerprints', () => {
  it('prints equal values the same whatever their key order', () => {
    expect(stableJson({ b: 1, a: [1, { d: 2, c: 3 }] })).toBe('{"a":[1,{"c":3,"d":2}],"b":1}');
    expect(fingerprint({ a: 1, b: 2 })).toBe(fingerprint({ b: 2, a: 1 }));
    expect(fingerprint(['title'])).not.toBe(fingerprint(['title', 'status']));
    expect(fingerprint(undefined)).toMatch(/^[0-9a-f]{8}$/);
  });

  it('maps each stored key to its config key, with collection defaults for sort and page size', () => {
    expect(config).toEqual({
      columns: ['title', 'status'],
      groupBy: 'status',
      limit: 50,
      rowHeight: 'default',
      sort: 'title',
      summary: undefined,
      where: undefined,
    });
    expect(viewConfigValues({ defaultSort: '-dueDate' }, { defaultSort: 'title' }).sort).toBe(
      '-dueDate',
    );
  });

  it('drops only the stored key whose config changed, keeping the rest', () => {
    const stored = {
      base: { columns: base.columns, sort: base.sort },
      columns: '["title"]',
      sort: '-dueDate',
      widths: { title: 300 },
    };

    const next = configBase({ ...config, columns: ['title', 'status', 'estimate'] });

    expect(staleKeys(stored, next)).toEqual(['columns']);
    expect(dropStale(stored, next)).toEqual({
      base: { sort: base.sort },
      sort: '-dueDate',
      widths: { title: 300 },
    });
    expect(dropStale(stored, base)).toBe(stored);
  });

  it('shows a new groupBy to someone who grouped by another field', () => {
    const stored = { base: { groupBy: base.groupBy }, groupBy: 'assignee' };
    const next = configBase({ ...config, groupBy: 'project' });

    expect(staleKeys(stored, next)).toEqual(['groupBy']);
    expect(dropStale(stored, next)).toEqual({});
  });

  it('resets nobody whose stored keys have no fingerprint yet', () => {
    const old = { columns: '["title"]', groupBy: 'assignee', rowHeight: 'tall' };

    expect(dropStale(old, configBase({ ...config, groupBy: 'project' }))).toEqual(old);
  });

  it('stamps written keys with the current config and forgets the fingerprints of removed keys', () => {
    const previous = { base: { sort: 'old', where: 'old' }, sort: 'title', where: { a: 1 } };

    expect(stampBase({ groupBy: 'status', sort: 'title' }, previous, base, ['groupBy'])).toEqual({
      base: { groupBy: base.groupBy, sort: 'old' },
      groupBy: 'status',
      sort: 'title',
    });
    expect(stampBase({ widths: {} }, undefined, base, [])).toEqual({ widths: {} });
  });

  it('patches fingerprints key by key, removing one with its value', () => {
    const stored = { base: { sort: 's' }, rowHeight: 'tall', sort: 'title' };

    expect(applyPreferencePatch(stored, { base: { rowHeight: 'r' }, rowHeight: 56 })).toEqual({
      base: { rowHeight: 'r', sort: 's' },
      rowHeight: 56,
      sort: 'title',
    });
    expect(
      applyPreferencePatch(
        { base: { rowHeight: 'r' }, rowHeight: 56 },
        {
          base: { rowHeight: null },
          rowHeight: null,
        },
      ),
    ).toEqual({});
  });
});

describe('isAdjusted', () => {
  it('is false without a stored setup, or when stored keys equal the config', () => {
    expect(isAdjusted(undefined, config)).toBe(false);
    expect(isAdjusted({ groupBy: 'status', base: { groupBy: base.groupBy } }, config)).toBe(false);
    expect(isAdjusted({ columns: '["title","status","-deal"]' }, config)).toBe(false);
    expect(isAdjusted({ sort: ['title'] }, config)).toBe(false);
    expect(isAdjusted({ where: { or: [] }, widths: {} }, config)).toBe(false);
  });

  it('is true for a stored key that differs from config, a filter, totals or widths', () => {
    expect(isAdjusted({ groupBy: 'assignee' }, config)).toBe(true);
    expect(isAdjusted({ columns: [{ accessor: 'title', active: true }] }, config)).toBe(true);
    expect(isAdjusted({ sort: '-dueDate' }, config)).toBe(true);
    expect(isAdjusted({ where: { status: { equals: 'done' } } }, config)).toBe(true);
    expect(isAdjusted({ summary: { amount: 'sum' } }, config)).toBe(true);
    expect(isAdjusted({ widths: { title: 300 } }, config)).toBe(true);
    expect(isAdjusted({ rowHeight: 'tall' }, config)).toBe(true);
  });
});

describe('Reset view after ungrouping', () => {
  it('counts an ungrouped view as adjusted when config groups it', () => {
    const grouped = viewConfigValues(
      { groupBy: 'status' },
      { defaultLimit: 50, defaultSort: 'title' },
    );

    expect(isAdjusted({ groupBy: '' }, grouped)).toBe(true);
  });
});

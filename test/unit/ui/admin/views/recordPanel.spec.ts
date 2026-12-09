import type { ClientCollectionConfig, ClientField, SanitizedCollectionConfig } from 'payload';
import { describe, expect, it, vi } from 'vitest';

import {
  clampPanelWidth,
  findPanelField,
  getPanelSettings,
  omitPanelFields,
  resolvePropertyPaths,
  resolveTitlePath,
} from '../../../../../packages/ui/src/admin/views/panel/config.js';
import { adjacentRecord } from '../../../../../packages/ui/src/admin/views/panel/recordSteps.js';
import { redirectRecordParam } from '../../../../../packages/ui/src/admin/views/panel/redirectRecord.js';
import { recordPanelStatus } from '../../../../../packages/ui/src/admin/views/panel/status.js';

const fields: ClientField[] = [
  { name: 'title', type: 'text' },
  { name: 'status', type: 'select', admin: { position: 'sidebar' } },
  { type: 'row', fields: [{ name: 'due', type: 'date' }] },
  { name: 'dates', type: 'group', fields: [{ name: 'start', type: 'date' }] },
  {
    type: 'tabs',
    tabs: [
      { label: 'Main', fields: [{ name: 'notes', type: 'textarea' }] },
      { name: 'meta', label: 'Meta', fields: [{ name: 'owner', type: 'text' }] },
    ],
  },
] as never;

const names = (list: ClientField[]): unknown =>
  list.map((field) =>
    'tabs' in field
      ? field.tabs.map((tab) => names(tab.fields))
      : 'fields' in field
        ? names(field.fields)
        : field.name,
  );

const collection = (admin: Record<string, unknown>): ClientCollectionConfig =>
  ({ admin, fields, slug: 'tasks' }) as never;

describe('record panel fields', () => {
  it.each([
    ['title', 'title', ''],
    ['due', 'due', ''],
    ['dates.start', 'start', 'dates'],
    ['notes', 'notes', ''],
    ['meta.owner', 'owner', 'meta'],
    ['dates', 'dates', ''],
  ])('finds %s through rows, groups and tabs', (path, name, parentPath) => {
    const found = findPanelField(fields, path);

    expect(found && 'name' in found.field ? found.field.name : undefined).toBe(name);
    expect(found?.parentPath).toBe(parentPath);
  });

  it('finds nothing for a missing or partial path', () => {
    expect(findPanelField(fields, 'missing')).toBeUndefined();
    expect(findPanelField(fields, 'title.extra')).toBeUndefined();
    expect(findPanelField(fields, 'owner')).toBeUndefined();
  });

  it('leaves the title and the properties out of the form, wherever they sit', () => {
    const omitted = omitPanelFields(fields, new Set(['title', 'due', 'dates.start', 'meta.owner']));

    expect(names(omitted)).toEqual(['status', [], [], [['notes'], []]]);
  });

  it('defaults the properties to the sidebar fields, and keeps configured ones in order', () => {
    expect(resolvePropertyPaths(collection({}), { hidden: [], width: 560 })).toEqual(['status']);
    expect(
      resolvePropertyPaths(collection({}), {
        hidden: [],
        properties: ['due', 'status'],
        width: 560,
      }),
    ).toEqual(['due', 'status']);
  });

  it('leaves hidden fields out of the default properties', () => {
    expect(resolvePropertyPaths(collection({}), { hidden: ['status'], width: 560 })).toEqual([]);
  });

  it('edits only a text-like useAsTitle in place', () => {
    expect(resolveTitlePath(collection({ useAsTitle: 'title' }))).toBe('title');
    expect(resolveTitlePath(collection({ useAsTitle: 'due' }))).toBeUndefined();
    expect(resolveTitlePath(collection({ useAsTitle: 'id' }))).toBeUndefined();
    expect(resolveTitlePath(collection({}))).toBeUndefined();
  });

  it('reads the panel settings from the client config, on by default, every default filled', () => {
    expect(getPanelSettings(collection({}))).toEqual({
      hidden: [],
      properties: undefined,
      width: 560,
    });
    expect(getPanelSettings(collection({ custom: { frogbot: { panel: false } } }))).toBe(false);
    expect(
      getPanelSettings(
        collection({ custom: { frogbot: { panel: { hidden: ['notes'], width: 700 } } } }),
      ),
    ).toEqual({ hidden: ['notes'], properties: undefined, width: 700 });
  });

  it('keeps a dragged width between 400 and 960 px', () => {
    expect(clampPanelWidth(120)).toBe(400);
    expect(clampPanelWidth(612.4)).toBe(612);
    expect(clampPanelWidth(2000)).toBe(960);
  });
});

describe('redirectRecordParam', () => {
  const config = (panel: unknown, slug = 'notes') => {
    const admin: SanitizedCollectionConfig['admin'] = { custom: { frogbot: { panel } } };

    return { admin, slug } as SanitizedCollectionConfig;
  };

  const companies = config(false, 'companies');
  const projects = config({ width: 560 }, 'projects');

  it('sends ?record to the edit page only when the panel is off', () => {
    const redirect = vi.fn();

    redirectRecordParam({
      collectionConfig: config(false),
      collections: [],
      record: '4 2',
      redirect,
    });

    redirectRecordParam({
      collectionConfig: config({ width: 560 }),
      collections: [],
      record: '9',
      redirect,
    });

    redirectRecordParam({
      collectionConfig: config(false),
      collections: [],
      record: undefined,
      redirect,
    });

    expect(redirect.mock.calls).toEqual([['/collections/notes/4%202']]);
  });

  it.each(['.', '..'])('does not redirect ?record=%s, a path step rather than an id', (record) => {
    const redirect = vi.fn();

    redirectRecordParam({ collectionConfig: config(false), collections: [], record, redirect });

    expect(redirect).not.toHaveBeenCalled();
  });

  it('sends ?record=<slug>:<id> to that edit page when either collection has no panel', () => {
    const redirect = vi.fn();
    const collections = [config({ width: 560 }), companies, projects];

    redirectRecordParam({
      collectionConfig: config({ width: 560 }),
      collections,
      record: 'companies:9',
      redirect,
    });

    redirectRecordParam({
      collectionConfig: config(false),
      collections,
      record: 'projects:4',
      redirect,
    });

    redirectRecordParam({
      collectionConfig: config({ width: 560 }),
      collections,
      record: 'projects:5',
      redirect,
    });

    expect(redirect.mock.calls).toEqual([
      ['/collections/companies/9'],
      ['/collections/projects/4'],
    ]);
  });
});

describe('recordPanelStatus', () => {
  const base = { autosave: false, canSave: true, editing: true, modified: false };

  it('shows Save while a form without autosave has edits or is new', () => {
    expect(recordPanelStatus({ ...base, modified: true })).toBe('save');
    expect(recordPanelStatus({ ...base, editing: false })).toBe('save');
  });

  it('shows nothing for a clean record without autosave', () => {
    expect(recordPanelStatus(base)).toBeUndefined();
  });

  it('shows Saved for an autosaved record', () => {
    expect(recordPanelStatus({ ...base, autosave: true, modified: true })).toBe('saved');
  });

  it('never offers Save without save access', () => {
    expect(recordPanelStatus({ ...base, canSave: false, modified: true })).toBeUndefined();
  });
});

describe('adjacentRecord', () => {
  const ids = ['a', 'b', 'c'];

  it('steps to the next and the previous record in view order', () => {
    expect(adjacentRecord(ids, 'b', 1)).toBe('c');
    expect(adjacentRecord(ids, 'b', -1)).toBe('a');
  });

  it('stops at either end', () => {
    expect(adjacentRecord(ids, 'c', 1)).toBeUndefined();
    expect(adjacentRecord(ids, 'a', -1)).toBeUndefined();
  });

  it('does nothing when the open record is not in the view', () => {
    expect(adjacentRecord(ids, 'z', 1)).toBeUndefined();
    expect(adjacentRecord([], 'a', -1)).toBeUndefined();
  });
});

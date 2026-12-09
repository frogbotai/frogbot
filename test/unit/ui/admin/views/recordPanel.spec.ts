import type { ClientCollectionConfig, ClientField, SanitizedCollectionConfig } from 'payload';
import { describe, expect, it, vi } from 'vitest';

import { compileCollectionViews } from '../../../../../packages/frogbot/src/config/collectionViews.js';
import {
  clampPanelWidth,
  findPanelField,
  getPanelSettings,
  isShortField,
  omitPanelFields,
  resolveAutoRowPaths,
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

  it('leaves the title and the properties out of the form, and drops the boxes they empty', () => {
    const omitted = omitPanelFields(fields, new Set(['title', 'due', 'dates.start', 'meta.owner']));

    expect(names(omitted)).toEqual(['status', [['notes'], []]]);
  });

  it('keeps a row, collapsible or group that still holds a field', () => {
    const omitted = omitPanelFields(
      [
        {
          type: 'row',
          fields: [
            { name: 'a', type: 'text' },
            { name: 'b', type: 'json' },
          ],
        },
        {
          name: 'g',
          type: 'group',
          fields: [
            { name: 'c', type: 'text' },
            { name: 'd', type: 'code' },
          ],
        },
      ] as never,
      new Set(['a', 'g.c']),
    );

    expect(names(omitted)).toEqual([['b'], ['d']]);
  });

  it('shows short fields as rows, in config order, through rows, collapsibles and groups, not tabs', () => {
    const config = {
      fields: [
        { name: 'title', type: 'text' },
        { name: 'done', type: 'checkbox' },
        { name: 'priority', type: 'select', options: [] },
        { name: 'notes', type: 'textarea' },
        {
          type: 'row',
          fields: [
            { name: 'due', type: 'date' },
            { name: 'meta', type: 'json' },
          ],
        },
        {
          type: 'collapsible',
          label: 'More',
          fields: [
            { name: 'score', type: 'number' },
            { name: 'tags', type: 'relationship', hasMany: true },
          ],
        },
        {
          name: 'address',
          type: 'group',
          fields: [
            { name: 'city', type: 'text' },
            { name: 'geo', type: 'point' },
            { name: 'body', type: 'richText' },
          ],
        },
        { name: 'cover', type: 'upload', relationTo: 'media' },
        { name: 'either', type: 'upload', relationTo: ['media', 'docs'] },
        { name: 'secret', type: 'text', admin: { hidden: true } },
        { name: 'off', type: 'text', admin: { disabled: true } },
        { name: 'listOnly', type: 'text', admin: { disabled: { listView: true } } },
        { name: 'internal', type: 'email' },
        { name: 'radio', type: 'radio', options: [] },
        { name: 'items', type: 'array', fields: [{ name: 'x', type: 'text' }] },
        { name: 'subtasks', type: 'join', collection: 'tasks', on: 'parent' },
        {
          type: 'tabs',
          tabs: [{ label: 'Tab', fields: [{ name: 'inTab', type: 'text' }] }],
        },
      ],
      slug: 'tasks',
    } as never;

    expect(
      resolveAutoRowPaths(config, new Set(['title', 'done', 'internal', 'address.geo'])),
    ).toEqual(['priority', 'due', 'score', 'tags', 'address.city', 'either', 'listOnly', 'radio']);
  });

  it('keeps system, own-component and read-only container fields in the body', () => {
    const config = {
      admin: { custom: { frogbot: { panel: { ownFields: ['twoFactor', 'meta.badge'] } } } },
      auth: true,
      fields: [
        { name: '_status', type: 'select', options: [], admin: { disabled: { bulkEdit: true } } },
        { name: '_verified', type: 'checkbox' },
        { name: 'twoFactor', type: 'checkbox' },
        { name: 'name', type: 'text' },
        { name: 'geo', type: 'point' },
        {
          name: 'meta',
          type: 'group',
          fields: [
            { name: 'badge', type: 'text' },
            { name: 'city', type: 'text' },
          ],
        },
        {
          name: 'locked',
          type: 'group',
          admin: { readOnly: true },
          fields: [{ name: 'source', type: 'text' }],
        },
        { type: 'row', admin: { readOnly: true }, fields: [{ name: 'code', type: 'text' }] },
        { type: 'row', admin: { hidden: true }, fields: [{ name: 'gone', type: 'text' }] },
      ],
      slug: 'users',
    } as never;

    expect(resolveAutoRowPaths(config, new Set())).toEqual(['name', 'meta.city']);
  });

  it('keeps the children of a container with its own Field component out of the rows', () => {
    const group = (admin?: object) => ({
      name: 'address',
      type: 'group',
      ...(admin ? { admin } : {}),
      fields: [
        { name: 'city', type: 'text' },
        { name: 'zip', type: 'text' },
      ],
    });

    const row = (admin?: object) => ({
      type: 'row',
      ...(admin ? { admin } : {}),
      fields: [{ name: 'lat', type: 'number' }],
    });

    const server = [
      { name: 'title', type: 'text' },
      group({ components: { Field: './AddressMap#AddressMap' } }),
      row({ components: { Field: './Row' } }),
    ];

    const compiled = compileCollectionViews({
      collection: { slug: 'places', fields: server },
    } as never);

    const client = {
      admin: { custom: { frogbot: { panel: compiled?.custom?.frogbot.panel } } },
      fields: [{ name: 'title', type: 'text' }, group(), row()],
      slug: 'places',
    } as never;

    expect(resolveAutoRowPaths(client, new Set(['title']))).toEqual([]);
  });

  it('leaves out a whole group that is hidden', () => {
    const config = {
      fields: [{ name: 'address', type: 'group', fields: [{ name: 'city', type: 'text' }] }],
      slug: 'places',
    } as never;

    expect(resolveAutoRowPaths(config, new Set(['address']))).toEqual([]);
  });

  it('leaves the Account card’s fields out of an auth collection’s rows', () => {
    const users = {
      auth: true,
      fields: [
        { name: 'email', type: 'email' },
        { name: 'enableAPIKey', type: 'checkbox' },
        { name: 'apiKey', type: 'text' },
        { name: 'name', type: 'text' },
      ],
      slug: 'users',
    } as never;

    expect(resolveAutoRowPaths(users, new Set())).toEqual(['name']);
  });

  it('counts an upload to one collection as a section, any other short type as a row', () => {
    expect(isShortField({ name: 'cover', type: 'upload', relationTo: 'media' } as never)).toBe(
      false,
    );
    expect(isShortField({ name: 'n', type: 'number' } as never)).toBe(true);
    expect(isShortField({ name: 'body', type: 'textarea' } as never)).toBe(false);
    expect(isShortField({ name: 'geo', type: 'point' } as never)).toBe(false);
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
      ownFields: [],
      properties: undefined,
      width: 560,
    });
    expect(getPanelSettings(collection({ custom: { frogbot: { panel: false } } }))).toBe(false);
    expect(
      getPanelSettings(
        collection({ custom: { frogbot: { panel: { hidden: ['notes'], width: 700 } } } }),
      ),
    ).toEqual({ hidden: ['notes'], ownFields: [], properties: undefined, width: 700 });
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

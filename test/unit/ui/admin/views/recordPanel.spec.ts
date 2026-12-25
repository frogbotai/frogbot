import type { ClientCollectionConfig, ClientField, SanitizedCollectionConfig } from 'payload';
import { describe, expect, it, vi } from 'vitest';

import { compileCollectionViews } from '../../../../../packages/frogbot/src/config/collectionViews.js';
import { resolveFieldAtPath } from '../../../../../packages/ui/src/admin/views/fieldPath.js';
import {
  clampPanelWidth,
  getPanelSettings,
  inlineSidebarFields,
  isShortField,
  omitPanelFields,
  resolveAutoRowPaths,
  resolvePropertyPaths,
  resolveTitlePath,
} from '../../../../../packages/ui/src/admin/views/panel/config.js';
import { panelLayout } from '../../../../../packages/ui/src/admin/views/panel/panelLayout.js';
import { adjacentRecord } from '../../../../../packages/ui/src/admin/views/panel/recordSteps.js';
import { redirectRecordParam } from '../../../../../packages/ui/src/admin/views/panel/redirectRecord.js';
import {
  panelSaveMode,
  recordPanelStatus,
} from '../../../../../packages/ui/src/admin/views/panel/status.js';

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
    const found = resolveFieldAtPath(fields, path);

    expect(found && 'name' in found.field ? found.field.name : undefined).toBe(name);
    expect(found?.parentPath).toBe(parentPath);
  });

  it('finds nothing for a missing or partial path', () => {
    expect(resolveFieldAtPath(fields, 'missing')).toBeUndefined();
    expect(resolveFieldAtPath(fields, 'title.extra')).toBeUndefined();
    expect(resolveFieldAtPath(fields, 'owner')).toBeUndefined();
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
        { name: 'formOff', type: 'number', admin: { disabled: { field: true, column: true } } },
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

  it('leaves sidebar groups, arrays, blocks and joins out of the default properties', () => {
    const sidebar = { position: 'sidebar' };
    const media = {
      fields: [
        { name: 'alt', type: 'text', admin: sidebar },
        {
          name: 'compliance',
          type: 'group',
          admin: { ...sidebar, readOnly: true },
          fields: [{ name: 'approved', type: 'checkbox' }],
        },
        { name: 'credits', type: 'array', admin: sidebar, fields: [] },
        { name: 'notes', type: 'blocks', admin: sidebar, blocks: [] },
        { name: 'mentionedIn', type: 'join', admin: sidebar, collection: 'mentions', on: 'target' },
      ],
      slug: 'media',
    } as never;

    expect(resolvePropertyPaths(media, { hidden: [], width: 560 })).toEqual(['alt']);
    expect(
      resolvePropertyPaths(media, { hidden: [], properties: ['compliance'], width: 560 }),
    ).toEqual(['compliance']);
  });

  it('moves sidebar fields into the main column, in config order', () => {
    const inlined = inlineSidebarFields([
      { name: 'body', type: 'textarea' },
      {
        name: 'compliance',
        type: 'group',
        admin: { description: 'Checked by legal.', position: 'sidebar', readOnly: true },
        fields: [{ name: 'approved', type: 'checkbox' }],
      },
      { name: 'notes', type: 'json' },
    ] as never);

    expect(inlined.map((field) => ('name' in field ? field.name : field.type))).toEqual([
      'body',
      'compliance',
      'notes',
    ]);
    expect(
      inlined.some(
        (field) => (field.admin as { position?: string } | undefined)?.position === 'sidebar',
      ),
    ).toBe(false);
    expect(inlined[1]?.admin).toMatchObject({ description: 'Checked by legal.', readOnly: true });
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
  const none = { autosave: false, drafts: false, showSaveDraftButton: false };
  const drafts = { ...none, drafts: true };
  const autosave = { ...drafts, autosave: true };
  const state = { canSave: true, editing: true, modified: false, saving: false };

  it.each([
    ['no drafts, clean', none, {}, { buttons: [] }],
    ['no drafts, modified', none, { modified: true }, { buttons: ['save'], marker: 'unsaved' }],
    ['no drafts, new', none, { editing: false }, { buttons: ['save'] }],
    ['drafts, clean', drafts, {}, { buttons: ['saveDraft', 'publish'] }],
    [
      'drafts, modified',
      drafts,
      { modified: true },
      { buttons: ['saveDraft', 'publish'], marker: 'unsaved' },
    ],
    ['drafts, new', drafts, { editing: false }, { buttons: ['saveDraft', 'publish'] }],
    ['autosave, clean', autosave, {}, { buttons: ['publish'], marker: 'saved' }],
    [
      'autosave, an edit waiting under 300 ms',
      autosave,
      { modified: true },
      { buttons: ['publish'], marker: 'saved' },
    ],
    ['autosave, saving', autosave, { saving: true }, { buttons: ['publish'], marker: 'saving' }],
    [
      'autosave, an edit kept while offline',
      autosave,
      { modified: true, offline: true },
      { buttons: ['publish'], marker: 'unsaved' },
    ],
    ['autosave, new', autosave, { editing: false }, { buttons: ['publish'] }],
    [
      'autosave with the Save draft button',
      { ...autosave, showSaveDraftButton: true },
      {},
      { buttons: ['saveDraft', 'publish'], marker: 'saved' },
    ],
  ] as const)('%s', (_, mode, change, expected) => {
    const status = recordPanelStatus({ ...mode, ...state, ...change });

    expect(status.buttons).toEqual(expected.buttons);
    expect(status.marker).toBe('marker' in expected ? expected.marker : undefined);
    expect(status.tag).toBeUndefined();
  });

  it('tags a clean draft with unpublished changes, never while it is being edited', () => {
    expect(recordPanelStatus({ ...drafts, ...state, versionStatus: 'changed' }).tag).toBe(
      'changed',
    );
    expect(recordPanelStatus({ ...autosave, ...state, versionStatus: 'draft' }).tag).toBe('draft');
    expect(
      recordPanelStatus({ ...drafts, ...state, modified: true, versionStatus: 'changed' }).tag,
    ).toBeUndefined();
    expect(
      recordPanelStatus({ ...drafts, ...state, versionStatus: 'published' }).tag,
    ).toBeUndefined();
  });

  it('shows nothing without save access', () => {
    for (const mode of [none, drafts, autosave]) {
      expect(recordPanelStatus({ ...mode, ...state, canSave: false, modified: true })).toEqual({
        buttons: [],
      });
    }
  });
});

describe('panelSaveMode', () => {
  const mode = (versions?: unknown) =>
    panelSaveMode({ fields: [], slug: 'tasks', versions } as never);

  it('reads the three configs the way Payload does', () => {
    expect(mode()).toEqual({ autosave: false, drafts: false, showSaveDraftButton: false });
    expect(mode({ drafts: true })).toEqual({
      autosave: false,
      drafts: true,
      showSaveDraftButton: false,
    });
    expect(mode({ drafts: { autosave: true } })).toEqual({
      autosave: true,
      drafts: true,
      showSaveDraftButton: false,
    });
    expect(mode({ drafts: { autosave: { showSaveDraftButton: true } } })).toEqual({
      autosave: true,
      drafts: true,
      showSaveDraftButton: true,
    });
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

  it('steps to the first or last record when the open one is not in the view', () => {
    expect(adjacentRecord(ids, 'z', 1)).toBe('a');
    expect(adjacentRecord(ids, 'z', -1)).toBe('c');
    expect(adjacentRecord([], 'a', -1)).toBeUndefined();
  });
});

describe('panelLayout', () => {
  it('pushes while the view keeps 720 px, and overlays below', () => {
    expect(panelLayout(1400, 560, 'overlay')).toBe('push');
    expect(panelLayout(1000, 560, 'push')).toBe('overlay');
  });

  it('holds the current layout inside the 100 px band around 720 px', () => {
    expect(panelLayout(560 + 690, 560, 'push')).toBe('push');
    expect(panelLayout(560 + 690, 560, 'overlay')).toBe('overlay');
    expect(panelLayout(560 + 750, 560, 'overlay')).toBe('overlay');
    expect(panelLayout(560 + 769, 560, 'overlay')).toBe('overlay');
  });

  it('switches once the room leaves the band', () => {
    expect(panelLayout(560 + 669, 560, 'push')).toBe('overlay');
    expect(panelLayout(560 + 670, 560, 'push')).toBe('push');
    expect(panelLayout(560 + 770, 560, 'overlay')).toBe('push');
  });
});

import type { Field, SanitizedCollectionPermission } from 'payload';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { resolveFieldAtPath } from '../../../../../packages/ui/src/admin/views/fieldPath.js';
import { primeDocPreferences } from '../../../../../packages/ui/src/admin/views/List/cellEdit/cellEditorState.js';
import { getEditableColumns } from '../../../../../packages/ui/src/admin/views/List/cellEdit/editable.js';
import {
  findEditableCells,
  isUnconditional,
} from '../../../../../packages/ui/src/admin/views/List/cellEdit/editableCells.js';

const kind = (type: string) => ({ custom: { frogbot: { kind: { type } } } });

const fields = [
  { name: 'name', type: 'text' },
  { name: 'notes', type: 'textarea' },
  { name: 'email', type: 'email' },
  { name: 'amount', type: 'number', admin: kind('money') },
  { name: 'score', type: 'number', admin: kind('rating') },
  { name: 'deal', type: 'number', admin: { ...kind('autonumber'), readOnly: true } },
  { name: 'stage', type: 'select', options: ['lead', 'won'] },
  { name: 'done', type: 'checkbox' },
  { name: 'due', type: 'date' },
  { name: 'owner', type: 'relationship', relationTo: 'users' },
  { name: 'tags', type: 'relationship', relationTo: 'tags', hasMany: true },
  { name: 'labels', type: 'select', hasMany: true, options: ['a'] },
  { name: 'body', type: 'richText' },
  { name: 'kind', type: 'radio', options: ['a'] },
  { name: 'locked', type: 'text', admin: { readOnly: true } },
  { name: 'secret', type: 'text', hidden: true },
  { name: 'total', type: 'number', virtual: true },
  { name: 'margin', type: 'number' },
  {
    type: 'row',
    fields: [{ name: 'region', type: 'text' }],
  },
  {
    type: 'tabs',
    tabs: [
      { name: 'meta', fields: [{ name: 'source', type: 'text' }] },
      { label: 'More', fields: [{ name: 'phone', type: 'text', admin: kind('phone') }] },
    ],
  },
  {
    name: 'address',
    type: 'group',
    fields: [{ name: 'city', type: 'text' }],
  },
  {
    name: 'audit',
    type: 'group',
    admin: { readOnly: true },
    fields: [{ name: 'by', type: 'text' }],
  },
];

const columns = [
  'id',
  ...fields.flatMap((field) => ('name' in field && field.name ? [field.name] : [])),
  'region',
  'meta.source',
  'phone',
  'address.city',
  'audit.by',
  'createdAt',
];

type FieldAccess = { create?: boolean; read?: boolean; update?: boolean; fields?: FieldsAccess };

type FieldsAccess = { [name: string]: FieldAccess | true } | true;

const permissions = (
  fieldPermissions: FieldsAccess = {},
  update = true,
): SanitizedCollectionPermission =>
  ({ fields: fieldPermissions, read: true, update }) as SanitizedCollectionPermission;

describe('getEditableColumns', () => {
  const access = (update = true) => ({ create: true, read: true, update });
  const allowed = permissions({
    ...Object.fromEntries(
      columns
        .filter((name) => !name.includes('.'))
        .map((name) => [name, access(name !== 'margin')]),
    ),
    address: { ...access(), fields: { city: access() } },
    audit: { ...access(), fields: { by: access() } },
    meta: { ...access(), fields: { source: access() } },
  });

  it('edits every supported, writable column when editable is true', () => {
    expect(getEditableColumns({ columns, editable: true, fields, permissions: allowed })).toEqual([
      'name',
      'notes',
      'email',
      'amount',
      'score',
      'stage',
      'done',
      'due',
      'owner',
      'region',
      'meta.source',
      'phone',
      'address.city',
    ]);
  });

  it('edits only the named columns', () => {
    expect(
      getEditableColumns({
        columns,
        editable: ['stage', 'amount', 'tags', 'body'],
        fields,
        permissions: allowed,
      }),
    ).toEqual(['amount', 'stage']);
  });

  it('leaves hasMany, unsupported, read-only, hidden, virtual and denied fields plain', () => {
    const editable = getEditableColumns({ columns, editable: true, fields, permissions: allowed });

    for (const path of [
      'tags',
      'labels',
      'body',
      'kind',
      'locked',
      'secret',
      'total',
      'deal',
      'margin',
      'audit.by',
      'id',
      'createdAt',
    ]) {
      expect(editable).not.toContain(path);
    }
  });

  it('edits nothing when the view is off or the collection denies update', () => {
    expect(getEditableColumns({ columns, editable: false, fields, permissions: allowed })).toEqual(
      [],
    );
    expect(
      getEditableColumns({ columns, editable: undefined, fields, permissions: allowed }),
    ).toEqual([]);
    expect(
      getEditableColumns({ columns, editable: true, fields, permissions: permissions({}, false) }),
    ).toEqual([]);
    expect(getEditableColumns({ columns, editable: true, fields, permissions: undefined })).toEqual(
      [],
    );
  });

  it('checks update access on each group above a nested field', () => {
    const denied = permissions({
      address: { create: true, read: true, update: false, fields: { city: { update: true } } },
    });

    expect(
      getEditableColumns({ columns, editable: ['address.city'], fields, permissions: denied }),
    ).toEqual([]);
  });

  it('leaves fields under a read-only, hidden or disabled row or collapsible plain', () => {
    const nested = [
      { type: 'collapsible', admin: { readOnly: true }, fields: [{ name: 'a', type: 'text' }] },
      { type: 'row', admin: { disabled: true }, fields: [{ name: 'b', type: 'text' }] },
      { type: 'row', hidden: true, fields: [{ name: 'c', type: 'text' }] },
      { type: 'row', fields: [{ name: 'd', type: 'text' }] },
    ];

    expect(
      getEditableColumns({
        columns: ['a', 'b', 'c', 'd'],
        editable: true,
        fields: nested,
        permissions: permissions({ a: access(), b: access(), c: access(), d: access() }),
      }),
    ).toEqual(['d']);
  });

  it('keeps a field that only opts out of bulk edit, filters or grouping editable', () => {
    const optedOut = [
      { name: 'stage', type: 'select', options: ['a'], admin: { disabled: { bulkEdit: true } } },
      { name: 'owner', type: 'text', admin: { disabled: { filter: true } } },
      { name: 'region', type: 'text', admin: { disabled: { groupBy: true } } },
      { name: 'gone', type: 'text', admin: { disabled: { field: true } } },
    ];

    const paths = ['stage', 'owner', 'region', 'gone'];

    expect(
      getEditableColumns({
        columns: paths,
        editable: true,
        fields: optedOut,
        permissions: permissions(Object.fromEntries(paths.map((path) => [path, access()]))),
      }),
    ).toEqual(['stage', 'owner', 'region']);
  });

  it('never edits the draft status', () => {
    const status = [
      {
        name: '_status',
        type: 'select',
        options: ['draft', 'published'],
        admin: { disabled: { bulkEdit: true } },
      },
    ];

    expect(
      getEditableColumns({
        columns: ['_status'],
        editable: true,
        fields: status,
        permissions: permissions({ _status: access() }),
      }),
    ).toEqual([]);
  });
});

describe('resolveFieldAtPath', () => {
  it('joins the named groups and tabs above a field, and leaves out rows and unnamed tabs', () => {
    const nested = [
      {
        type: 'tabs',
        tabs: [
          {
            name: 'billing',
            fields: [
              {
                type: 'row',
                fields: [
                  { name: 'address', type: 'group', fields: [{ name: 'city', type: 'text' }] },
                ],
              },
            ],
          },
        ],
      },
    ];

    expect(resolveFieldAtPath(nested, 'billing.address.city')?.parentPath).toBe('billing.address');
    expect(resolveFieldAtPath(fields, 'phone')?.parentPath).toBe('');
  });
});

describe('isUnconditional', () => {
  const fields: Field[] = [
    { name: 'title', type: 'text' },
    {
      name: 'address',
      type: 'group',
      fields: [
        { name: 'country', type: 'text' },
        { name: 'city', type: 'text', admin: { condition: () => true } },
      ],
    },
    {
      name: 'hidden',
      type: 'group',
      admin: { condition: () => true },
      fields: [{ name: 'note', type: 'text' }],
    },
    {
      type: 'row',
      admin: { condition: () => true },
      fields: [{ name: 'discount', type: 'number' }],
    },
    {
      type: 'tabs',
      tabs: [
        {
          name: 'billing',
          admin: { condition: () => true },
          fields: [{ name: 'plan', type: 'text' }],
        },
      ],
    },
  ];

  it('opens instantly only when no field on the path has a condition', () => {
    expect(isUnconditional(fields, 'title')).toBe(true);
    expect(isUnconditional(fields, 'address.country')).toBe(true);
    expect(isUnconditional(fields, 'address.city')).toBe(false);
    expect(isUnconditional(fields, 'hidden.note')).toBe(false);
    expect(isUnconditional(fields, 'discount')).toBe(false);
    expect(isUnconditional(fields, 'billing.plan')).toBe(false);
    expect(isUnconditional(fields, 'missing')).toBe(false);
  });
});

describe('findEditableCells', () => {
  it("asks a named tab's own update access for each record", async () => {
    const update = ({ doc }: { doc: { id: number } }) => doc.id === 1;
    const docs = [{ id: 1 }, { id: 2 }];

    const cells = await findEditableCells({
      collectionConfig: {
        access: { update: () => true },
        fields: [
          { name: 'title', type: 'text' },
          {
            type: 'tabs',
            tabs: [
              { name: 'billing', access: { update }, fields: [{ name: 'plan', type: 'text' }] },
            ],
          },
        ],
        slug: 'orders',
      } as never,
      columns: ['title', 'billing.plan'],
      docs,
      req: { payload: { find: () => Promise.resolve({ docs }) } } as never,
    });

    expect(cells).toEqual({ 1: ['title', 'billing.plan'], 2: ['title'] });
  });
});

describe('primeDocPreferences', () => {
  afterEach(() => vi.unstubAllGlobals());

  const prime = (fetch: typeof globalThis.fetch) => {
    const syncPreference = vi.fn();

    vi.stubGlobal('fetch', fetch);

    return {
      result: primeDocPreferences({
        apiRoute: '/api',
        collectionSlug: 'deals',
        id: '7',
        signal: new AbortController().signal,
        syncPreference,
      }),
      syncPreference,
    };
  };

  it("hands the stored preferences to Payload's cache under the record's key", async () => {
    const fields = { notes: { collapsed: true } };
    const fetch = vi.fn(() => Promise.resolve(Response.json({ value: { fields } })));
    const { result, syncPreference } = prime(fetch);

    await expect(result).resolves.toEqual({ fields });
    expect(fetch).toHaveBeenCalledWith(
      '/api/payload-preferences/collection-deals-7',
      expect.objectContaining({ credentials: 'include' }),
    );
    expect(syncPreference).toHaveBeenCalledWith('collection-deals-7', { fields });
  });

  it('caches null when the record has no preferences, so the form never asks again', async () => {
    const { result, syncPreference } = prime(() =>
      Promise.resolve(new Response(null, { status: 404 })),
    );

    await expect(result).resolves.toEqual({ fields: {} });
    expect(syncPreference).toHaveBeenCalledWith('collection-deals-7', null);
  });

  it('rejects when the network fails, instead of leaving the form waiting', async () => {
    const { result, syncPreference } = prime(() =>
      Promise.reject(new TypeError('Failed to fetch')),
    );

    await expect(result).rejects.toThrow('Failed to fetch');
    expect(syncPreference).not.toHaveBeenCalled();
  });
});

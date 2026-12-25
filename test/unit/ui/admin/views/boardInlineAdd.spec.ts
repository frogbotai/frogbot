import type { Field } from 'payload';
import { describe, expect, it } from 'vitest';

import { getInlineAdd } from '../../../../../packages/ui/src/admin/views/Board/inlineAdd.js';
import {
  newCardData,
  pinnedCardValues,
  planNewCard,
} from '../../../../../packages/ui/src/admin/views/Board/newCard.js';

const title: Field = { name: 'title', type: 'text', required: true };
const status: Field = { name: 'status', type: 'select', options: ['todo', 'done'] };

const check = (
  fields: Field[],
  options: {
    auth?: unknown;
    groupBy?: string;
    permissions?: unknown;
    upload?: unknown;
    useAsTitle?: string;
  } = {},
) =>
  getInlineAdd({
    collectionConfig: {
      admin: { useAsTitle: 'useAsTitle' in options ? options.useAsTitle : 'title' },
      auth: options.auth,
      fields,
      upload: options.upload,
    } as never,
    groupBy: options.groupBy ?? 'status',
    permissions: options.permissions as never,
  });

const missing = (fields: Field[]) => check(fields).required;

const required = (field: Partial<Field> & { name: string }) =>
  ({ type: 'text', required: true, ...field }) as Field;

describe('getInlineAdd', () => {
  it('adds inline when the title is the only required field', () => {
    expect(check([title, status])).toEqual({ groupRequired: false, inline: true, required: [] });
  });

  it('accepts a textarea title and a title inside a row', () => {
    expect(check([{ ...title, type: 'textarea' } as Field, status]).inline).toBe(true);
    expect(check([{ type: 'row', fields: [title] }, status]).inline).toBe(true);
  });

  it('opens the form without a usable title', () => {
    expect(check([title, status], { useAsTitle: undefined }).inline).toBe(false);
    expect(check([title, status], { useAsTitle: 'id' }).inline).toBe(false);
    expect(check([{ name: 'title', type: 'number' }, status]).inline).toBe(false);
    expect(check([{ name: 'meta', type: 'group', fields: [title] }, status]).inline).toBe(false);
    expect(check([{ ...title, virtual: 'project.name' }, status]).inline).toBe(false);
  });

  it('opens the form when the user cannot create the title', () => {
    expect(check([title, status], { permissions: { fields: { status: true } } }).inline).toBe(
      false,
    );
    expect(
      check([title, status], { permissions: { fields: { status: true, title: true } } }).inline,
    ).toBe(true);
    expect(check([title, status], { permissions: { fields: true } }).inline).toBe(true);
  });

  it('opens the form when the user cannot create the group field', () => {
    const can = { create: true, read: true, update: true, validate: true };

    expect(check([title, status], { permissions: { fields: { title: can } } }).inline).toBe(false);
    expect(
      check([title, status], { permissions: { fields: { status: can, title: can } } }).inline,
    ).toBe(true);
    expect(
      check([title, { name: 'workflow', type: 'group', fields: [status] }], {
        groupBy: 'workflow.status',
        permissions: { fields: { title: true, workflow: { ...can, fields: {} } } },
      }).inline,
    ).toBe(false);
    expect(
      check([title, { name: 'workflow', type: 'group', fields: [status] }], {
        groupBy: 'workflow.status',
        permissions: { fields: { title: true, workflow: { ...can, fields: { status: can } } } },
      }).inline,
    ).toBe(true);
  });

  it('opens the form for upload and local-auth collections', () => {
    expect(check([title, status], { upload: {} }).inline).toBe(false);
    expect(check([title, status], { auth: { disableLocalStrategy: false } }).inline).toBe(false);
    expect(check([title, status], { auth: { disableLocalStrategy: true } }).inline).toBe(true);
  });

  it('lists a required field with no default or beforeValidate hook, and whether a picker sets it', () => {
    expect(check([title, status, required({ name: 'owner' })])).toEqual({
      groupRequired: false,
      inline: true,
      required: [{ path: 'owner', pickable: true }],
    });
    expect(missing([title, status, required({ name: 'owner', defaultValue: 'me' })])).toEqual([]);
    expect(
      missing([
        title,
        status,
        required({ name: 'owner', hooks: { beforeValidate: [({ value }) => value] } }),
      ]),
    ).toEqual([]);
    expect(missing([title, status, required({ name: 'owner', virtual: true })])).toEqual([]);
  });

  it('can pick selects, radios, one relationship, dates, text and numbers, not uploads or rich data', () => {
    const pickable = (field: Partial<Field> & { name: string }) =>
      missing([title, status, required(field)])[0]?.pickable;

    expect(pickable({ name: 'a', type: 'select', options: ['x'] } as never)).toBe(true);
    expect(pickable({ name: 'a', type: 'radio', options: ['x'] } as never)).toBe(true);
    expect(pickable({ name: 'a', type: 'relationship', relationTo: 'projects' } as never)).toBe(
      true,
    );
    expect(pickable({ name: 'a', type: 'date' } as never)).toBe(true);
    expect(pickable({ name: 'a', type: 'number' } as never)).toBe(true);
    expect(
      pickable({ name: 'a', type: 'relationship', relationTo: 'projects', hasMany: true } as never),
    ).toBe(false);
    expect(
      pickable({ name: 'a', type: 'relationship', relationTo: ['projects', 'teams'] } as never),
    ).toBe(false);
    expect(pickable({ name: 'a', type: 'upload', relationTo: 'media' } as never)).toBe(false);
    expect(pickable({ name: 'a', type: 'blocks', blocks: [] } as never)).toBe(false);
    expect(pickable({ name: 'a', type: 'richText' } as never)).toBe(false);
  });

  it.each([
    ['a month', { admin: { date: { pickerAppearance: 'monthOnly' } } }, false],
    ['a time', { admin: { date: { pickerAppearance: 'timeOnly' } } }, false],
    ['a date with a timezone', { timezone: true }, false],
    ['a day and time', { admin: { date: { pickerAppearance: 'dayAndTime' } } }, true],
    [
      'a field drawn by its own component',
      { admin: { components: { Field: '/My#Field' } } },
      false,
    ],
  ])('says whether a picker can set %s', (_, options, pickable) => {
    const field = required({ name: 'due', type: 'date', ...options } as never);

    expect(missing([title, status, field])).toEqual([{ path: 'due', pickable }]);
  });

  it('walks rows, collapsibles, tabs and groups', () => {
    const owner = required({ name: 'owner' });
    const paths = (fields: Field[]) => missing(fields).map(({ path }) => path);

    expect(paths([title, status, { type: 'row', fields: [owner] }])).toEqual(['owner']);
    expect(paths([title, status, { type: 'collapsible', label: 'More', fields: [owner] }])).toEqual(
      ['owner'],
    );
    expect(
      paths([title, status, { type: 'tabs', tabs: [{ label: 'One', fields: [owner] }] }]),
    ).toEqual(['owner']);
    expect(
      paths([title, status, { type: 'tabs', tabs: [{ name: 'one', fields: [owner] }] }]),
    ).toEqual(['one.owner']);
    expect(paths([title, status, { name: 'meta', type: 'group', fields: [owner] }])).toEqual([
      'meta.owner',
    ]);
  });

  it('skips array and blocks rows but not a required array itself', () => {
    expect(
      missing([
        title,
        status,
        { name: 'lines', type: 'array', fields: [required({ name: 'sku' })] },
      ]),
    ).toEqual([]);
    expect(
      missing([title, status, { name: 'lines', type: 'array', required: true, fields: [] }]),
    ).toEqual([{ path: 'lines', pickable: false }]);
  });

  it('skips the group field, nested or not, and flags it when required', () => {
    expect(check([title, { ...status, required: true }])).toEqual({
      groupRequired: true,
      inline: true,
      required: [],
    });
    expect(
      check([title, { name: 'workflow', type: 'group', fields: [{ ...status, required: true }] }], {
        groupBy: 'workflow.status',
      }),
    ).toEqual({ groupRequired: true, inline: true, required: [] });
    expect(
      check(
        [
          title,
          { type: 'tabs', tabs: [{ name: 'workflow', fields: [{ ...status, required: true }] }] },
        ],
        { groupBy: 'workflow.status' },
      ),
    ).toEqual({ groupRequired: true, inline: true, required: [] });
  });
});

describe('new card values', () => {
  const inlineAdd = {
    groupRequired: false,
    inline: true,
    required: [
      { path: 'project', pickable: true },
      { path: 'cover', pickable: false },
    ],
  };

  it('fills required fields from the filter first, then asks with pickers, else the form', () => {
    expect(planNewCard(inlineAdd, { cover: 3, project: 1 })).toEqual({ inline: true, pickers: [] });
    expect(planNewCard(inlineAdd, { cover: 3 })).toEqual({ inline: true, pickers: ['project'] });
    expect(planNewCard(inlineAdd, { project: 1 })).toMatchObject({ inline: false });
  });

  it('turns a URL id into a number for a relationship, and nests dot paths', () => {
    const fields = [
      { name: 'project', relationTo: 'projects', type: 'relationship' },
      { name: 'code', type: 'text' },
    ] as never;

    expect(
      pinnedCardValues(fields, [{ code: { equals: '12' } }, { project: { in: '4' } }]),
    ).toEqual({ code: '12', project: 4 });
    expect(
      pinnedCardValues(fields, [
        { id: { equals: '3' }, 'project.name': { equals: 'Website' } },
        { createdAt: { equals: '2026-12-08' } },
      ]),
    ).toEqual({});
    expect(
      newCardData({
        groupBy: 'meta.status',
        picks: { 'meta.tag': { label: 'A', value: 'a' } },
        pinned: { 'meta.owner': 1 },
        title: 'x',
        titleField: 'title',
        value: 'todo',
      }),
    ).toEqual({ meta: { owner: 1, status: 'todo', tag: 'a' }, title: 'x' });
  });
});

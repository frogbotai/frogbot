import type { ClientField, Field } from 'payload';
import { describe, expect, it } from 'vitest';

import { getInlineAdd } from '../../../../../packages/ui/src/admin/views/Board/inlineAdd.js';
import {
  boardSortLabel,
  pinnedCardValues,
  planNewCard,
} from '../../../../../packages/ui/src/admin/views/Board/newCard.js';
import { pinnedValues } from '../../../../../packages/ui/src/admin/views/groups/keys.js';

const title = { name: 'title', type: 'text', required: true } as Field;
const status = { name: 'status', type: 'select', options: ['todo', 'done'] } as Field;

const inlineAdd = (fields: Field[]) =>
  getInlineAdd({
    collectionConfig: { admin: { useAsTitle: 'title' }, fields } as never,
    groupBy: 'status',
  });

describe('pinnedValues', () => {
  it('pins nothing from a several-branch or, at the root or inside an and, or from a multi-value in', () => {
    expect(pinnedValues({ or: [{ project: { equals: 1 } }, { project: { equals: 2 } }] })).toEqual(
      {},
    );
    expect(
      pinnedValues({
        and: [{ or: [{ project: { equals: 1 } }, { assignee: { equals: 3 } }] }],
      }),
    ).toEqual({});
    expect(pinnedValues({ project: { in: [1, 2] } })).toEqual({});
    expect(pinnedValues({ project: { in: '1,2' } })).toEqual({});
    expect(
      pinnedValues({
        or: [
          {
            and: [{ project: { equals: 1 } }, { or: [{ a: { equals: 1 } }, { b: { equals: 2 } }] }],
          },
        ],
      }),
    ).toEqual({ project: 1 });
  });
});

describe('pinnedCardValues', () => {
  const fields = [
    { name: 'title', type: 'text' },
    { name: 'project', type: 'relationship', relationTo: 'projects' },
    { name: 'meta', type: 'group', fields: [{ name: 'owner', type: 'text' }] },
    {
      type: 'tabs',
      tabs: [{ name: 'details', fields: [{ name: 'code', type: 'text' }] }],
    },
  ] as unknown as ClientField[];

  it('drops id, timestamps and a related document field, and keeps a named group field', () => {
    expect(
      pinnedCardValues(fields, [
        {
          and: [
            { id: { equals: 4 } },
            { createdAt: { equals: '2026-01-01' } },
            { 'project.name': { equals: 'Website' } },
            { 'meta.owner': { equals: 'ada' } },
            { project: { equals: '7' } },
          ],
        },
      ]),
    ).toEqual({ 'meta.owner': 'ada', project: 7 });
  });

  it('keeps a value pinned on a field inside a named tab', () => {
    expect(pinnedCardValues(fields, [{ 'details.code': { equals: 'X1' } }])).toEqual({
      'details.code': 'X1',
    });
  });
});

describe('getInlineAdd + planNewCard', () => {
  it('treats a required field with a function default as covered', () => {
    const add = inlineAdd([
      title,
      status,
      {
        name: 'priority',
        type: 'select',
        options: ['low'],
        required: true,
        defaultValue: () => 'low',
      },
    ]);

    expect(add.required).toEqual([]);
    expect(planNewCard(add, {})).toEqual({ inline: true, pickers: [] });
  });

  it('opens the form for a required hasMany relationship or upload, unless the filter pins it', () => {
    const tags = {
      name: 'tags',
      type: 'relationship',
      relationTo: 'tags',
      hasMany: true,
      required: true,
    } as Field;

    const cover = { name: 'cover', type: 'upload', relationTo: 'media', required: true } as Field;

    expect(planNewCard(inlineAdd([title, status, tags]), {}).inline).toBe(false);
    expect(planNewCard(inlineAdd([title, status, cover]), {}).inline).toBe(false);
    expect(planNewCard(inlineAdd([title, status, cover]), { cover: 3 })).toEqual({
      inline: true,
      pickers: [],
    });
  });

  it('gives a required text field inside a named tab a picker at its stored path', () => {
    const add = inlineAdd([
      title,
      status,
      {
        type: 'tabs',
        tabs: [{ name: 'details', fields: [{ name: 'code', type: 'text', required: true }] }],
      },
    ]);

    expect(add.required).toEqual([{ path: 'details.code', pickable: true }]);
    expect(planNewCard(add, {})).toEqual({ inline: true, pickers: ['details.code'] });
  });
});

describe('boardSortLabel', () => {
  const fields = [
    { name: 'customer', label: 'Customer', relationTo: 'customers', type: 'relationship' },
    { name: 'items', fields: [{ name: 'due', label: 'Due date', type: 'date' }], type: 'array' },
    { name: 'meta', fields: [{ name: 'code', label: false, type: 'text' }], type: 'group' },
  ] as ClientField[];

  const i18n = { language: 'en', t: (key: string) => key } as never;

  it.each([
    ['customer', 'Customer'],
    ['customer.name', 'Customer'],
    ['items.due', 'Due date'],
    ['meta.code', 'meta.code'],
    ['gone', 'gone'],
  ])('names a sort by %s', (path, label) => {
    expect(boardSortLabel(fields, path, i18n)).toBe(`Sorted by ${label} ↑`);
  });
});

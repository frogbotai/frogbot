import type { SanitizedCollectionConfig } from 'payload';
import { describe, expect, it } from 'vitest';

import {
  getCardSelect,
  getLoadedColumns,
} from '../../../../../packages/ui/src/admin/views/cards/select.js';
import type { CardThumbnail } from '../../../../../packages/ui/src/admin/views/cards/thumbnail.js';

const hook = () => undefined;

const fields = [
  { name: 'title', type: 'text' },
  { name: 'done', type: 'checkbox' },
  { name: 'body', type: 'textarea' },
  { name: 'due', type: 'date', timezone: true },
  { name: 'cover', type: 'upload', relationTo: 'media' },
  { name: 'owner', type: 'relationship', relationTo: 'users' },
  { name: 'ownerName', type: 'text', virtual: 'owner.name' },
  { name: 'guarded', type: 'text', access: { read: () => true } },
  { name: 'guardedOwner', type: 'relationship', access: { read: () => true }, relationTo: 'users' },
  { name: 'guardedName', type: 'text', virtual: 'guardedOwner.name' },
  { name: 'computed', type: 'text', hooks: { afterRead: [hook] }, virtual: true },
  { name: 'rich', type: 'richText' },
  { name: 'steps', type: 'array', fields: [], flattenedFields: [] },
  {
    name: 'meta',
    type: 'group',
    flattenedFields: [
      { name: 'kind', type: 'text' },
      { name: 'at', type: 'date', timezone: true },
      { name: 'computed', type: 'text', hooks: { afterRead: [hook] } },
    ],
  },
  {
    name: 'guardedGroup',
    type: 'group',
    access: { read: () => true },
    flattenedFields: [{ name: 'kind', type: 'text' }],
  },
  { name: 'updatedAt', type: 'date' },
];

const config = (extra: object = {}) =>
  ({
    admin: { custom: { frogbot: { useAsDone: 'done' } }, useAsTitle: 'title' },
    flattenedFields: fields,
    hooks: {},
    timestamps: true,
    ...extra,
  }) as unknown as SanitizedCollectionConfig;

const select = (
  accessors: string[],
  {
    collection = config(),
    components,
    thumbnail = false,
  }: {
    collection?: SanitizedCollectionConfig;
    components?: object;
    thumbnail?: CardThumbnail;
  } = {},
) =>
  getCardSelect({
    collectionConfig: collection,
    columns: accessors.map((accessor) => ({ accessor, active: true })),
    components,
    thumbnail,
  });

const base = { done: true, title: true, updatedAt: true };

describe('getCardSelect', () => {
  it('selects the shown fields with the title, done, image and time zone fields', () => {
    expect(
      select(['id', 'due', 'meta.kind', 'meta.at', 'ownerName'], {
        thumbnail: { field: 'cover', fit: 'cover', upload: false },
      }),
    ).toEqual({
      ...base,
      cover: true,
      due: true,
      due_tz: true,
      meta: { at: true, at_tz: true, kind: true },
      owner: true,
      ownerName: true,
    });
  });

  it('leaves out columns turned off', () => {
    expect(
      getCardSelect({
        collectionConfig: config(),
        columns: [{ accessor: 'body', active: false }],
        components: undefined,
        thumbnail: false,
      }),
    ).toEqual(base);
  });

  it.each([
    'computed',
    'guarded',
    'guardedGroup.kind',
    'guardedName',
    'meta.computed',
    'missing',
    'rich',
    'steps',
  ])('loads whole records for a shown %s', (accessor) => {
    expect(select([accessor])).toBeUndefined();
  });

  it.each(['afterOperation', 'afterRead', 'beforeRead'])(
    'loads whole records for a collection with an %s hook',
    (name) => {
      expect(select([], { collection: config({ hooks: { [name]: [hook] } }) })).toBeUndefined();
    },
  );

  it('loads whole records for the view’s own components and for an upload’s own image', () => {
    expect(select([], { components: { Card: '/Card#Card' } })).toBeUndefined();
    expect(select([], { components: { afterCards: ['/After#After'] } })).toBeUndefined();
    expect(select([], { components: {} })).toEqual(base);
    expect(select([], { thumbnail: { fit: 'cover', upload: true } })).toBeUndefined();
    expect(select([], { thumbnail: { fit: 'cover', upload: false } })).toEqual(base);
  });
});

describe('getLoadedColumns', () => {
  const columns = ['id', 'due', 'meta.kind', 'body'].map((accessor) => ({ accessor })) as never;

  it('keeps the columns the rows hold, and all of them for whole records', () => {
    expect(
      getLoadedColumns(columns, { due: true, meta: { kind: true } }).map((item) => item.accessor),
    ).toEqual(['id', 'due', 'meta.kind']);
    expect(getLoadedColumns(columns, undefined)).toBe(columns);
  });
});

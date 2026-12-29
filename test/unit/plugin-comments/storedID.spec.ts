import { type FrogBotRequest, toStoredID } from 'frogbot';
import { expect, it } from 'vitest';

const uuid = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const objectID = '507f1f77bcf86cd799439011';
const ids = [
  uuid.toUpperCase(),
  objectID.toUpperCase(),
  '7',
  '05',
  '1.5',
  'NaN',
  '2147483647',
  '2147483648',
  'A-1',
  uuid,
  objectID,
];

const stored = (name: string, defaultIDType: 'number' | 'text', type?: 'number' | 'text') => {
  const flattenedFields = type ? [{ name: 'id', type }] : [];
  const collections = { posts: { config: { flattenedFields } } };
  const req = {
    frogbot: { collections, db: { defaultIDType, name } },
  } as unknown as FrogBotRequest;

  return ids.map((id) => toStoredID({ collection: 'posts', id, req })).filter((id) => id !== null);
};

it('keeps only the ids a collection can hold, as it stores them', () => {
  expect(stored('sqlite', 'number')).toEqual([7, 2147483647, 2147483648]);
  expect(stored('postgres', 'number')).toEqual([7, 2147483647]);
  expect(stored('postgres', 'text')).toEqual([uuid, uuid]);
  expect(stored('mongoose', 'text')).toEqual([objectID, objectID]);
  expect(stored('postgres', 'number', 'number')).toEqual([7, 1.5, 2147483647, 2147483648]);
  expect(stored('mongoose', 'text', 'text')).toEqual(ids);
  expect(stored('postgres', 'text', 'text')).toEqual(ids);
});

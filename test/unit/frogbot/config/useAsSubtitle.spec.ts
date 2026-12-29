import type { CollectionConfig } from 'frogbot';
import { describe, expect, it } from 'vitest';

import { compileCollectionViews } from '../../../../packages/frogbot/src/config/collectionViews.js';

const companies: CollectionConfig = {
  slug: 'companies',
  fields: [
    { name: 'name', type: 'text' },
    { name: 'headcount', type: 'number' },
    { name: 'parent', type: 'relationship', relationTo: 'companies' },
    { name: 'nameRef', type: 'text', virtual: 'name' },
    {
      name: 'billing',
      type: 'group',
      fields: [{ name: 'city', type: 'text' }],
    },
  ],
};

const fields: CollectionConfig['fields'] = [
  { name: 'name', type: 'text' },
  { name: 'company', type: 'relationship', relationTo: 'companies' },
  { name: 'logo', type: 'upload', relationTo: 'media' },
  { name: 'owner', type: 'relationship', relationTo: 'companies', access: { read: () => false } },
  { name: 'either', type: 'relationship', relationTo: ['companies', 'media'] },
  { name: 'companyRef', type: 'text', virtual: 'company' },
  { name: 'parentRef', type: 'text', virtual: 'company.parent' },
  { name: 'logoRef', type: 'number', virtual: 'logo' },
  { name: 'idRef', type: 'text', virtual: 'company.id' },
  { name: 'ownerName', type: 'text', virtual: 'owner.name' },
  { name: 'eitherName', type: 'text', virtual: 'either.name' },
  { name: 'missingName', type: 'text', virtual: 'company.missing' },
  { name: 'nestedVirtual', type: 'text', virtual: 'company.nameRef' },
  { name: 'companyName', type: 'text', virtual: 'company.name' },
  { name: 'parentName', type: 'text', virtual: 'company.parent.name' },
  { name: 'headcount', type: 'number', virtual: 'company.headcount' },
  { name: 'billingCity', type: 'text', virtual: 'company.billing.city' },
  { name: 'aliases', type: 'text', hasMany: true },
  { name: 'scores', type: 'number', hasMany: true },
  {
    name: 'address',
    type: 'group',
    fields: [{ name: 'geo', type: 'group', fields: [{ name: 'city', type: 'text' }] }],
  },
  { name: 'cityRef', type: 'text', virtual: 'address.geo.city' },
  { type: 'row', fields: [{ name: 'region', type: 'text' }] },
  { type: 'collapsible', label: 'More', fields: [{ name: 'notes', type: 'textarea' }] },
  { type: 'tabs', tabs: [{ label: 'Contact', fields: [{ name: 'email', type: 'email' }] }] },
];

const compile = (useAsSubtitle: string[]) => () => {
  const deals: CollectionConfig = { slug: 'deals', fields, admin: { useAsSubtitle } };

  return compileCollectionViews({ collection: deals, collections: [deals, companies] });
};

describe('the useAsSubtitle startup check', () => {
  it.each([
    ['ends at a relationship', 'companyRef'],
    ["ends at the related record's relationship", 'parentRef'],
    ['ends at an upload', 'logoRef'],
    ["ends at the related record's id", 'idRef'],
    ['goes through a relationship that sets access.read', 'ownerName'],
    ['goes through a polymorphic relationship', 'eitherName'],
    ["names a field the related collection doesn't have", 'missingName'],
    ['ends at another virtual field', 'nestedVirtual'],
  ])('rejects a virtual path field that %s', (_, entry) => {
    expect(compile(['name', entry])).toThrow(
      new RegExp(`Collection "deals" admin\\.useAsSubtitle entry "${entry}" can't be shown`),
    );
  });

  it('rejects a virtual path into a collection the config does not have', () => {
    const deals: CollectionConfig = {
      slug: 'deals',
      fields,
      admin: { useAsSubtitle: ['companyName'] },
    };

    expect(() => compileCollectionViews({ collection: deals })).toThrow(
      /entry "companyName" can't be shown/,
    );
  });

  it('accepts every entry kind the docs list', () => {
    expect(
      compile([
        'companyName',
        'parentName',
        'headcount',
        'billingCity',
        'cityRef',
        'aliases',
        'scores',
        'address.geo.city',
        'region',
        'notes',
        'email',
      ]),
    ).not.toThrow();
  });
});

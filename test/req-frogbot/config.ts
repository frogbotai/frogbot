import type { Block, CollectionConfig, Field } from 'frogbot';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import { record } from './probe.js';

export const fieldHookNames = [
  'beforeValidate',
  'beforeChange',
  'afterChange',
  'afterRead',
  'beforeDuplicate',
] as const;

function hooked(name: string): Field {
  return {
    name,
    type: 'text',
    hooks: {
      beforeValidate: [({ req, value }) => (record(`${name}.beforeValidate`, req), value)],
      beforeChange: [({ req, value }) => (record(`${name}.beforeChange`, req), value)],
      afterChange: [({ req, value }) => (record(`${name}.afterChange`, req), value)],
      afterRead: [({ req, value }) => (record(`${name}.afterRead`, req), value)],
      beforeDuplicate: [({ req, value }) => (record(`${name}.beforeDuplicate`, req), value)],
    },
  };
}

const sharedBlock: Block = {
  slug: 'shared',
  fields: [hooked('sharedBlock')],
};

export const nestedPaths = [
  'top',
  'inArray',
  'inBlock',
  'inGroup',
  'inNamedTab',
  'inUnnamedTab',
  'inRow',
  'inCollapsible',
  'deep',
  'sharedBlock',
] as const;

const Items: CollectionConfig = {
  slug: 'items',
  access: openAccess,
  fields: [
    hooked('top'),
    { name: 'list', type: 'array', fields: [hooked('inArray')] },
    {
      name: 'layout',
      type: 'blocks',
      blocks: [
        { slug: 'inline', fields: [hooked('inBlock')] },
        {
          slug: 'nest',
          fields: [
            {
              name: 'group',
              type: 'group',
              fields: [{ name: 'rows', type: 'array', fields: [hooked('deep')] }],
            },
          ],
        },
      ],
    },
    { name: 'refs', type: 'blocks', blocks: ['shared'] },
    { name: 'box', type: 'group', fields: [hooked('inGroup')] },
    {
      type: 'tabs',
      tabs: [
        { name: 'named', fields: [hooked('inNamedTab')] },
        { label: 'Unnamed', fields: [hooked('inUnnamedTab')] },
      ],
    },
    { type: 'row', fields: [hooked('inRow')] },
    { type: 'collapsible', label: 'More', fields: [hooked('inCollapsible')] },
  ],
};

const Holders: CollectionConfig = {
  slug: 'holders',
  access: openAccess,
  fields: [{ name: 'item', type: 'relationship', relationTo: 'items' }],
};

const Members: CollectionConfig = {
  slug: 'members',
  auth: true,
  access: openAccess,
  fields: [
    {
      name: 'probe',
      type: 'text',
      virtual: true,
      hooks: {
        afterRead: [({ req }) => (record('probe.afterRead', req), null)],
      },
    },
  ],
};

export default await buildTestConfig({
  blocks: [sharedBlock],
  collections: [Members, Items, Holders],
});

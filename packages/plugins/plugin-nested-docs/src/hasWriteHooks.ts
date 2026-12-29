import type { CollectionConfig, Config } from 'payload';
import { traverseFields } from 'payload';

const collectionHooks = [
  'beforeOperation',
  'beforeValidate',
  'beforeChange',
  'afterChange',
  'afterOperation',
] as const;

const fieldHooks = ['beforeValidate', 'beforeChange', 'afterChange'] as const;

/** Whether saving a document of the collection runs a hook on the collection or on one of its fields. */
export function hasWriteHooks({
  collection,
  config,
}: {
  collection: CollectionConfig;
  config: Config;
}): boolean {
  let found = collectionHooks.some((name) => collection.hooks?.[name]?.length);

  traverseFields({
    callback: ({ field }) => {
      const hooks = 'hooks' in field ? field.hooks : undefined;

      found ||= fieldHooks.some((name) => hooks?.[name]?.length);
    },
    config,
    fields: collection.fields,
  });

  return found;
}

import type { Collection, CollectionConfig, FlattenedField, FrogBotRequest } from 'frogbot';

type Data = Record<string, unknown>;

type Scope = {
  filesSlug: string;
  inLocale?: boolean;
  req: FrogBotRequest;
};

const LIST_OPERATIONS = ['find', 'findVersions', 'update', 'delete'];

const VERSION_OPERATIONS = ['findVersions', 'findVersionByID'];

const RECORD_OPERATIONS = [
  ...LIST_OPERATIONS,
  'findVersionByID',
  'findByID',
  'create',
  'updateByID',
  'deleteByID',
  'restoreVersion',
];

const isData = (value: unknown): value is Data =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isPlain = (value: Data) => {
  const prototype: unknown = Object.getPrototypeOf(value);

  return prototype === Object.prototype || prototype === null;
};

function related(slug: string, value: unknown, scope: Scope): unknown {
  const collection = scope.req.frogbot.collections[slug] as Collection | undefined;

  if (!collection || !isData(value)) return value;

  const record = withoutFileText(collection.config.flattenedFields, value, {
    ...scope,
    inLocale: false,
  });

  if (slug !== scope.filesSlug) return record;

  const { text: _, ...file } = record;

  return file;
}

function reference(slugs: string | string[], value: unknown, scope: Scope): unknown {
  if (typeof slugs === 'string') return related(slugs, value, scope);

  return isData(value) && typeof value.relationTo === 'string'
    ? { ...value, value: related(value.relationTo, value.value, scope) }
    : value;
}

function richText(value: unknown, scope: Scope): unknown {
  if (Array.isArray(value)) return value.map((item) => richText(item, scope));

  if (!isData(value) || !isPlain(value)) return value;

  if (typeof value.relationTo === 'string' && isData(value.value)) {
    return reference([value.relationTo], value, scope);
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [key, richText(child, scope)]),
  );
}

function fieldValue(field: FlattenedField, value: unknown, scope: Scope): unknown {
  if (field.type === 'richText') return richText(value, scope);

  if (Array.isArray(value)) return value.map((item) => fieldValue(field, item, scope));

  if (!isData(value)) return value;

  switch (field.type) {
    case 'relationship':
    case 'upload':
      return reference(field.relationTo, value, scope);
    case 'join':
      return Array.isArray(value.docs)
        ? { ...value, docs: value.docs.map((doc) => reference(field.collection, doc, scope)) }
        : value;
    case 'blocks': {
      const block =
        field.blocks.find((entry) => typeof entry !== 'string' && entry.slug === value.blockType) ??
        scope.req.frogbot.config.blocks?.find(({ slug }) => slug === value.blockType);

      return block && typeof block !== 'string'
        ? withoutFileText(block.flattenedFields, value, scope)
        : value;
    }

    case 'array':
    case 'group':
    case 'tab':
      return withoutFileText(field.flattenedFields, value, scope);
    default:
      return value;
  }
}

function withoutFileText(fields: FlattenedField[], record: Data, scope: Scope): Data {
  const copy = { ...record };

  for (const field of fields) {
    const value = record[field.name];

    if (typeof value !== 'object' || value === null) continue;

    const byLocale =
      scope.req.locale === 'all' && !scope.inLocale && 'localized' in field && field.localized;

    copy[field.name] =
      byLocale && isData(value)
        ? Object.fromEntries(
            Object.entries(value).map(([locale, item]) => [
              locale,
              fieldValue(field, item, { ...scope, inLocale: true }),
            ]),
          )
        : fieldValue(field, value, scope);
  }

  return copy;
}

/**
 * Leaves each file's stored text out of the records a REST response sends, once every hook of the
 * app has seen them whole. The REST handlers call an operation without `overrideAccess`, which the
 * Local API always sets, so server code keeps the text.
 */
export function withoutTextInResponses(
  filesSlug: string,
  collection: CollectionConfig,
): CollectionConfig {
  return {
    ...collection,
    hooks: {
      ...collection.hooks,
      afterOperation: [
        ...(collection.hooks?.afterOperation ?? []),
        ({ args, operation, req, result }) => {
          const { overrideAccess, populate } = args as {
            overrideAccess?: boolean;
            populate?: Data;
          };

          if (
            req.payloadAPI !== 'REST' ||
            overrideAccess !== undefined ||
            populate?.[filesSlug] ||
            !RECORD_OPERATIONS.includes(operation)
          ) {
            return result;
          }

          const { flattenedFields } = req.frogbot.collections[collection.slug].config;
          const scope = { filesSlug, req };

          const respond = (record: unknown): unknown => {
            if (!isData(record)) return record;

            return VERSION_OPERATIONS.includes(operation) && isData(record.version)
              ? { ...record, version: withoutFileText(flattenedFields, record.version, scope) }
              : withoutFileText(flattenedFields, record, scope);
          };

          const { docs } = result as { docs?: unknown };

          return (
            LIST_OPERATIONS.includes(operation) && Array.isArray(docs)
              ? { ...(result as object), docs: docs.map(respond) }
              : respond(result)
          ) as typeof result;
        },
      ],
    },
  };
}

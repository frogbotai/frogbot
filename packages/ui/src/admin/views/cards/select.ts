import type {
  Column,
  ColumnPreference,
  FlattenedField,
  SanitizedCollectionConfig,
  SelectIncludeType,
} from 'payload';
import { appendDateTimezoneSelectFields } from 'payload/shared';

import { getPath, mergePaths, setPath } from '../cells.js';
import { getUseAsDone } from '../records/state.js';
import { type CardThumbnail, hasCardImage } from './thumbnail.js';

const CONTAINERS = new Set(['array', 'blocks', 'group', 'richText', 'tab']);

function findSteps(fields: FlattenedField[], path: string): FlattenedField[] | undefined {
  const [name, ...rest] = path.split('.');
  const field = fields.find((item) => item.name === name);

  if (!field) return undefined;
  if (!rest.length) return [field];

  const inner =
    'flattenedFields' in field ? findSteps(field.flattenedFields, rest.join('.')) : undefined;

  return inner && [field, ...inner];
}

const readsRecord = (field: FlattenedField) =>
  Boolean(field.access?.read) || Boolean('hooks' in field && field.hooks?.afterRead?.length);

/**
 * Payload's `select` for the fields a built-in card draws, as Payload's list selects its columns.
 * `undefined` loads whole records: for the view's own components, which may read any field, for
 * collection read hooks, for a shown field whose value or access can depend on the rest of the
 * record, and for a card drawn from its own upload.
 */
export function getCardSelect({
  collectionConfig,
  columns,
  components,
  thumbnail,
}: {
  collectionConfig: SanitizedCollectionConfig;
  columns: ColumnPreference[];
  components: object | undefined;
  thumbnail: CardThumbnail;
}): SelectIncludeType | undefined {
  const { admin, flattenedFields, hooks } = collectionConfig;

  if (Object.values(components ?? {}).some(Boolean)) return undefined;
  if (hooks.afterOperation?.length || hooks.afterRead?.length || hooks.beforeRead?.length) {
    return undefined;
  }

  if (thumbnail && !thumbnail.field && hasCardImage(thumbnail)) return undefined;

  const paths = new Set(
    [
      ...columns.filter(({ active }) => active).map(({ accessor }) => accessor),
      admin.useAsTitle,
      getUseAsDone(collectionConfig),
      thumbnail ? thumbnail.field : undefined,
      collectionConfig.timestamps ? 'updatedAt' : undefined,
    ].filter((path): path is string => path !== undefined && path !== 'id'),
  );

  let select: SelectIncludeType = {};

  for (const path of paths) {
    const steps = findSteps(flattenedFields, path);
    const field = steps?.at(-1);

    if (!steps || !field) return undefined;
    if (CONTAINERS.has(field.type) || steps.some(readsRecord)) return undefined;
    if ('virtual' in field && typeof field.virtual === 'string') {
      paths.add(field.virtual.split('.')[0]);
    }

    select = mergePaths(select, setPath(path, true)) as SelectIncludeType;
  }

  appendDateTimezoneSelectFields({ fields: flattenedFields, select });

  return select;
}

/** The columns whose fields the rows hold: one just turned on waits for the rows that carry it. */
export function getLoadedColumns(
  columns: Column[],
  select: SelectIncludeType | undefined,
): Column[] {
  return select
    ? columns.filter(({ accessor }) => accessor === 'id' || getPath(select, accessor))
    : columns;
}

import { InvalidConfiguration } from 'payload';

import type { CollectionConfig } from '../collections/config/types.js';
import type { Field, TabAsField } from '../fields/config/types.js';
import { flattenTopLevelFields } from '../seams/config.js';
import { resolveFieldPath } from './fieldPath.js';

const SUBTITLE_FIELD_TYPES: readonly Field['type'][] = ['text', 'textarea', 'email', 'number'];
const SUBTITLE_DOCS = 'https://docs.frogbot.ai/admin/admin-navigation#subtitles-and-images';

type FieldOrTab = Field | TabAsField;

function getVirtual(field: FieldOrTab): unknown {
  return 'virtual' in field ? field.virtual : undefined;
}

function isStoredText(field: FieldOrTab | undefined): boolean {
  if (!field || field.type === 'tab' || !SUBTITLE_FIELD_TYPES.includes(field.type)) return false;

  const virtual = getVirtual(field);

  return virtual === undefined || virtual === false;
}

function hasReadAccess(field: FieldOrTab): boolean {
  return 'access' in field && field.access?.read !== undefined;
}

function isVirtualPathToText(
  virtual: string,
  root: readonly Field[],
  collections: readonly CollectionConfig[],
): boolean {
  const segments = virtual.split('.');
  let fields: readonly Field[] | undefined = root;
  let related = false;

  for (const [index, segment] of segments.entries()) {
    const field: FieldOrTab | undefined = fields
      ? flattenTopLevelFields(fields).find((each) => 'name' in each && each.name === segment)
      : undefined;

    if (!field) return false;

    if (index === segments.length - 1) {
      return isStoredText(field) && (related || !hasReadAccess(field));
    }

    if (hasReadAccess(field)) return false;

    if (field.type === 'group' || field.type === 'tab') {
      fields = field.fields;
    } else if (
      (field.type === 'relationship' || field.type === 'upload') &&
      typeof field.relationTo === 'string'
    ) {
      const target: string = field.relationTo;

      fields = collections.find(({ slug }) => slug === target)?.fields;
      related = true;
    } else {
      return false;
    }
  }

  return false;
}

function isSubtitleField(
  field: FieldOrTab | undefined,
  collection: CollectionConfig,
  collections: readonly CollectionConfig[],
): boolean {
  if (isStoredText(field)) return true;
  if (!field || field.type === 'tab' || !SUBTITLE_FIELD_TYPES.includes(field.type)) return false;

  const virtual = getVirtual(field);

  return (
    typeof virtual === 'string' && isVirtualPathToText(virtual, collection.fields, collections)
  );
}

/**
 * Fails startup unless every `admin.useAsSubtitle` entry names a field Cmd+K can show as text.
 * `collections` is every collection in the config, so a virtual path can be followed into them.
 */
export function validateUseAsSubtitle(
  collection: CollectionConfig,
  collections: readonly CollectionConfig[] = [collection],
): void {
  const paths: unknown = collection.admin?.useAsSubtitle;
  if (paths === undefined) return;

  const problem = (detail: string) =>
    new InvalidConfiguration(
      `[frogbot] Collection "${collection.slug}" admin.useAsSubtitle ${detail} Each entry must name a text, textarea, email or number field, top level or a dot path into a group; for a related record's value, list a virtual path field that ends at one, such as { name: 'companyName', type: 'text', virtual: 'company.name' }, through relationships that don't set access.read. See ${SUBTITLE_DOCS}`,
    );

  if (!Array.isArray(paths)) throw problem('must be an array of field names.');

  for (const path of paths as unknown[]) {
    if (
      typeof path !== 'string' ||
      !isSubtitleField(resolveFieldPath(collection.fields, path)?.at(-1), collection, collections)
    ) {
      throw problem(`entry "${String(path)}" can't be shown as a subtitle.`);
    }
  }
}

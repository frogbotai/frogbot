import type { CollectionConfig } from '../collections/config/types.js';
import type { Field, Tab } from '../fields/config/types.js';
import type { SearchFilterField } from './types.js';

export type SearchFieldNode = {
  field: Field;
  path: string;
  localized: boolean;
  repeated: boolean;
  /** Has a column, hidden or not. */
  persisted: boolean;
  /** Hidden from API output: only access rules may filter on it, never a caller's `where`. */
  hidden: boolean;
  readGuarded: boolean;
};

type Ancestry = Omit<SearchFieldNode, 'field'>;

const credentialSegment =
  /^(password|hash|salt|token|credentials|privatekey|apikey|apisecret|accesstoken|refreshtoken|secret|clientsecret|connectionstring|resetpasswordtoken|resetpasswordexpiration|verificationtoken|verificationcode|_verified|loginattempts|lockuntil)$/i;

function joinPath(parent: string, name: string): string {
  return name ? [parent, name].filter(Boolean).join('.') : parent;
}

function entryName(entry: Field | Tab): string {
  return 'name' in entry && typeof entry.name === 'string' ? entry.name : '';
}

function inherit(parent: Ancestry, entry: Field | Tab): Ancestry {
  return {
    path: joinPath(parent.path, entryName(entry)),
    localized: parent.localized || ('localized' in entry && entry.localized === true),
    repeated:
      parent.repeated || ('type' in entry && (entry.type === 'array' || entry.type === 'blocks')),
    persisted: parent.persisted && !('virtual' in entry && Boolean(entry.virtual)),
    hidden: parent.hidden || ('hidden' in entry && entry.hidden === true),
    readGuarded: parent.readGuarded || ('access' in entry && Boolean(entry.access?.read)),
  };
}

export function getFieldNodes(fields: readonly Field[]): Map<string, SearchFieldNode[]> {
  const nodes = new Map<string, SearchFieldNode[]>();

  function visit(items: readonly Field[], parent: Ancestry): void {
    for (const field of items) {
      const node: SearchFieldNode = { field, ...inherit(parent, field) };

      if (entryName(field)) nodes.set(node.path, [...(nodes.get(node.path) ?? []), node]);

      if (field.type === 'tabs') {
        for (const tab of field.tabs) {
          visit(tab.fields, inherit(node, tab));
        }
      } else if (field.type === 'blocks') {
        for (const block of field.blocks) {
          if (typeof block === 'string') continue;

          visit(block.fields, node);
        }
      } else if ('fields' in field && Array.isArray(field.fields)) {
        visit(field.fields, node);
      }
    }
  }

  visit(fields, {
    path: '',
    localized: false,
    repeated: false,
    persisted: true,
    hidden: false,
    readGuarded: false,
  });

  return nodes;
}

function getFilterType(field: Field): SearchFilterField['type'] | undefined {
  switch (field.type) {
    case 'checkbox':
      return 'boolean';
    case 'date':
      return 'date';
    case 'number':
      return 'number';
    case 'email':
    case 'radio':
    case 'select':
    case 'text':
    case 'textarea':
      return 'string';
    case 'relationship':
    case 'upload':
      return typeof field.relationTo === 'string' ? 'id' : undefined;
    default:
      return undefined;
  }
}

/**
 * Whether a hidden field is marked `custom: { frogbot: { accessFilter: true } }`: a plugin's access
 * rule filters on it, so every search index keeps it as a filter field.
 */
export function isAccessFilter(field: Field): boolean {
  const custom =
    'custom' in field ? (field.custom as { frogbot?: unknown } | undefined) : undefined;

  const frogbot = custom?.frogbot as { accessFilter?: unknown } | undefined;

  return frogbot?.accessFilter === true;
}

function isCredentialPath(path: string): boolean {
  return path.split('.').some((segment) => credentialSegment.test(segment));
}

export function getEligibleFields({
  collection,
  nodes,
  localizeStatus,
}: {
  collection: CollectionConfig;
  nodes: Map<string, SearchFieldNode[]>;
  localizeStatus: boolean;
}): SearchFilterField[] {
  const candidates: SearchFilterField[] = [
    { path: 'id', type: 'id', localized: false, many: false },
  ];

  if (collection.timestamps !== false) {
    candidates.push(
      { path: 'createdAt', type: 'date', localized: false, many: false },
      { path: 'updatedAt', type: 'date', localized: false, many: false },
    );
  }

  if (collection.trash) {
    candidates.push({ path: 'deletedAt', type: 'date', localized: false, many: false });
  }

  if (
    collection.versions &&
    typeof collection.versions === 'object' &&
    collection.versions.drafts
  ) {
    candidates.push({ path: '_status', type: 'string', localized: localizeStatus, many: false });
  }

  for (const [path, matches] of nodes) {
    if (matches.length !== 1 || isCredentialPath(path)) continue;

    if (path === 'id' || path === '_status' || (path === 'deletedAt' && collection.trash)) {
      continue;
    }

    const [{ field, localized, repeated, persisted, hidden, readGuarded }] = matches;
    const type = getFilterType(field);

    if (!type || repeated || !persisted || readGuarded) continue;

    if (hidden && !isAccessFilter(field)) continue;

    const many = 'hasMany' in field && field.hasMany === true;

    candidates.push({ path, type, localized, many, ...(hidden ? { hidden } : {}) });
  }

  return [...new Map(candidates.map((field) => [field.path, field])).values()];
}

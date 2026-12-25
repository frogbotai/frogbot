import type {
  ClientCollectionConfig,
  ClientField,
  PayloadComponent,
  SanitizedCollectionConfig,
} from 'payload';
import { fieldIsSidebar } from 'payload/shared';

/** The record panel's width bounds and default, in px; core validates `admin.panel.width` with them. */
export const PANEL_WIDTH = { default: 560, max: 960, min: 400 } as const;

/** The panel's settings as the client config carries them: off, or every setting resolved. */
export type PanelSettings =
  | false
  | {
      hidden: string[];
      /** Fields with their own `Field` component, which stay in the panel body. */
      ownFields?: string[];
      properties?: string[];
      width: number;
    };

/** The panel components a collection sets in `admin.components.panel`. */
export type PanelComponents = {
  actions?: PayloadComponent[];
  afterFields?: PayloadComponent[];
  beforeFields?: PayloadComponent[];
  Component?: PayloadComponent;
  footer?: PayloadComponent[];
  Header?: PayloadComponent;
};

/** The collection's panel settings with every default filled in, or `false` when it has none. */
export function getPanelSettings(collectionConfig: ClientCollectionConfig): PanelSettings {
  const frogbot = collectionConfig.admin?.custom?.frogbot as
    { panel?: false | Partial<Exclude<PanelSettings, false>> } | undefined;

  const panel = frogbot?.panel;

  if (panel === false) return false;

  return {
    hidden: panel?.hidden ?? [],
    ownFields: panel?.ownFields ?? [],
    properties: panel?.properties,
    width: panel?.width ?? PANEL_WIDTH.default,
  };
}

export function getPanelComponents(collection: SanitizedCollectionConfig): PanelComponents {
  return (collection.custom?.frogbot as { panel?: PanelComponents } | undefined)?.panel ?? {};
}

/** The preference key that holds a user's panel width for a collection. */
export function getPanelPreferenceKey(collectionSlug: string): string {
  return `collection-${collectionSlug}-panel`;
}

export function clampPanelWidth(width: number, viewport = Infinity): number {
  return Math.round(Math.min(PANEL_WIDTH.max, viewport, Math.max(PANEL_WIDTH.min, width)));
}

type Named = ClientField & { name: string };

function isNamed(field: ClientField): field is Named {
  return 'name' in field && typeof field.name === 'string';
}

function childFields(field: ClientField): ClientField[] | undefined {
  if (
    'fields' in field &&
    (field.type === 'group' || field.type === 'collapsible' || field.type === 'row')
  ) {
    return field.fields;
  }

  return undefined;
}

/**
 * The field a dot path names, with the parent path it renders under: top level, inside a group
 * or named tab, or through unnamed rows, collapsibles, groups and tabs.
 */
export function findPanelField(
  fields: ClientField[],
  path: string,
  parentPath = '',
): { field: ClientField; parentPath: string } | undefined {
  const [name, ...rest] = path.split('.');

  for (const field of fields) {
    if (field.type === 'tabs') {
      for (const tab of field.tabs) {
        if ('name' in tab && tab.name) {
          if (tab.name === name && rest.length) {
            const found = findPanelField(tab.fields, rest.join('.'), join(parentPath, tab.name));
            if (found) return found;
          }
        } else {
          const found = findPanelField(tab.fields, path, parentPath);
          if (found) return found;
        }
      }

      continue;
    }

    if (isNamed(field) && field.type !== 'group') {
      if (field.name === name && rest.length === 0) return { field, parentPath };
      continue;
    }

    if (isNamed(field)) {
      if (field.name !== name) continue;
      if (rest.length === 0) return { field, parentPath };

      return findPanelField(field.fields, rest.join('.'), join(parentPath, field.name));
    }

    const children = childFields(field);

    if (children) {
      const found = findPanelField(children, path, parentPath);
      if (found) return found;
    }
  }

  return undefined;
}

function join(parent: string, name: string): string {
  return parent ? `${parent}.${name}` : name;
}

/**
 * The fields with the given paths left out, wherever they sit, so the panel's form doesn't render
 * the title and the property rows a second time. A row, collapsible or group left with no fields
 * goes too, so no empty box or heading stays behind.
 */
export function omitPanelFields(
  fields: ClientField[],
  paths: Set<string>,
  parentPath = '',
): ClientField[] {
  return fields.flatMap((field): ClientField[] => {
    if (field.type === 'tabs') {
      return [
        {
          ...field,
          tabs: field.tabs.map((tab) => ({
            ...tab,
            fields: omitPanelFields(
              tab.fields,
              paths,
              'name' in tab && tab.name ? join(parentPath, tab.name) : parentPath,
            ),
          })),
        },
      ];
    }

    if (isNamed(field)) {
      const path = join(parentPath, field.name);
      if (paths.has(path)) return [];

      if (field.type !== 'group') return [field];
      const kept = omitPanelFields(field.fields, paths, path);

      return field.fields.length && !kept.length ? [] : [{ ...field, fields: kept }];
    }

    const children = childFields(field);
    if (!children) return [field];
    const kept = omitPanelFields(children, paths, parentPath);

    return children.length && !kept.length ? [] : [{ ...field, fields: kept }];
  });
}

/**
 * The fields with `admin.position: 'sidebar'` moved into the main column, in config order, as
 * Payload's `disableSidebar` does for upload collections. The panel has one column, so a sidebar
 * field it doesn't pin as a property renders with the other long fields, before `afterFields`.
 */
export function inlineSidebarFields(fields: ClientField[]): ClientField[] {
  return fields.map((field) =>
    fieldIsSidebar(field)
      ? ({ ...field, admin: { ...field.admin, position: undefined } } as ClientField)
      : field,
  );
}

const CONTAINER_TYPES = new Set(['array', 'blocks', 'group', 'join']);

/**
 * The panel's property paths: the configured ones, or the top-level sidebar fields. A sidebar
 * group, array or blocks field holds its own fields, and a join lists records, so they stay out of
 * the label and value grid and render whole, with their heading and description, among the panel's
 * sections.
 */
export function resolvePropertyPaths(
  collectionConfig: ClientCollectionConfig,
  settings: Exclude<PanelSettings, false>,
): string[] {
  if (settings.properties) return [...new Set(settings.properties)];

  return collectionConfig.fields
    .filter((field) => fieldIsSidebar(field) && isNamed(field) && !CONTAINER_TYPES.has(field.type))
    .map((field) => (field as Named).name)
    .filter((name) => !settings.hidden.includes(name));
}

/** The title field the panel edits in place: `useAsTitle`, when it's a text-like field. */
export function resolveTitlePath(collectionConfig: ClientCollectionConfig): string | undefined {
  const path = collectionConfig.admin?.useAsTitle;
  if (!path || path === 'id') return undefined;
  const found = findPanelField(collectionConfig.fields, path);

  return found && ['email', 'text', 'textarea'].includes(found.field.type) ? path : undefined;
}

const SHORT_TYPES = new Set([
  'checkbox',
  'date',
  'email',
  'number',
  'radio',
  'relationship',
  'select',
  'text',
  'upload',
]);

const AUTH_FIELDS = new Set(['apiKey', 'email', 'enableAPIKey', 'username']);

/**
 * Whether a field reads as one line, so the panel shows it as a property row: a short type, except
 * an upload to one collection, which shows as an Attachments section. An auth collection's
 * `email`, `username` and API key fields belong to its Account card instead.
 */
export function isShortField(field: ClientField): boolean {
  if (!SHORT_TYPES.has(field.type)) return false;

  return field.type !== 'upload' || typeof field.relationTo !== 'string';
}

/**
 * The short fields the panel shows as rows after the pinned `properties`, in config order: top
 * level, through unnamed rows and collapsibles, and inside named groups. Fields in tabs stay in
 * their tabs, and so do the fields of a read-only container, fields with their own `Field`
 * component and Payload's `_`-prefixed system fields. `exclude` holds the pinned, hidden, title
 * and done paths.
 */
export function resolveAutoRowPaths(
  collectionConfig: ClientCollectionConfig,
  exclude: ReadonlySet<string>,
): string[] {
  const auth = Boolean(collectionConfig.auth);
  const settings = getPanelSettings(collectionConfig);
  const own = new Set(settings ? settings.ownFields : undefined);

  const walk = (fields: ClientField[], parentPath: string): string[] =>
    fields.flatMap((field) => {
      if (field.type === 'tabs') return [];

      const admin = field.admin as
        | { disabled?: boolean | { field?: boolean }; hidden?: unknown; readOnly?: unknown }
        | undefined;

      const disabled =
        admin?.disabled === true ||
        (typeof admin?.disabled === 'object' && admin.disabled.field === true);

      if (admin?.hidden || disabled) return [];

      if (!isNamed(field)) {
        const children = childFields(field);

        return children && !admin?.readOnly ? walk(children, parentPath) : [];
      }

      const path = join(parentPath, field.name);
      if (field.name.startsWith('_') || exclude.has(path) || own.has(path)) return [];
      if (field.type === 'group') return admin?.readOnly ? [] : walk(field.fields, path);
      if (auth && !parentPath && AUTH_FIELDS.has(field.name)) return [];

      return isShortField(field) ? [path] : [];
    });

  return walk(collectionConfig.fields, '');
}

/** The preference key that holds whether a user opened a collection's extra panel rows. */
export function getPanelRowsPreferenceKey(collectionSlug: string): string {
  return `collection-${collectionSlug}-panel-rows`;
}

/** Auto rows that show before "Show N more fields". */
export const AUTO_ROWS_SHOWN = 8;

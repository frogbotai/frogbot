import {
  type CollectionConfig as PayloadCollectionConfig,
  InvalidConfiguration,
  type PayloadComponent,
} from 'payload';

type PaginationConfig = NonNullable<NonNullable<PayloadCollectionConfig['admin']>['pagination']>;

import { validateAdminIcon } from '../admin/icons.js';
import { getCellEditMode, getFieldKindType } from '../admin/views/cellEdit.js';
import { SUMMARY_OPERATIONS, type SummaryKind } from '../admin/views/summary.js';
import type { CollectionView, CollectionViewMetadata } from '../admin/views/types.js';
import {
  findViewConfigProblems,
  isKnownViewType,
  reportViewConfigProblems,
} from '../admin/views/validate.js';
import type { CollectionConfig } from '../collections/config/types.js';
import type { Field, TabAsField } from '../fields/config/types.js';
import { flattenTopLevelFields } from '../seams/config.js';
import { getFieldNodes } from '../search/getEligibleFields.js';
import { didYouMean } from '../utilities/didYouMean.js';

const DEFAULT_VIEW: CollectionView = { type: 'list' };

/** The rows a list opens with, and the cards per board column page, unless a view sets its own. */
export const LIST_DEFAULT_LIMIT = 50;
/** The field types a list or board view can group by: Payload's groupable types. */
export const GROUP_BY_FIELD_TYPES: readonly Field['type'][] = [
  'text',
  'textarea',
  'number',
  'select',
  'relationship',
  'date',
  'checkbox',
  'radio',
  'email',
  'upload',
];

function resolveField(fields: Field[], path: string): Field | TabAsField | undefined {
  const [name, ...rest] = path.replace(/^-/, '').split('.');
  const field = flattenTopLevelFields(fields).find(
    (candidate) => 'name' in candidate && candidate.name === name,
  );

  if (!field) return undefined;
  if (rest.length === 0) return field;

  return 'fields' in field ? resolveField(field.fields, rest.join('.')) : undefined;
}

function resolveGroupByField(fields: Field[], path: string): Field | undefined {
  const field = resolveField(fields, path);

  if (!field || field.type === 'tab' || !GROUP_BY_FIELD_TYPES.includes(field.type)) {
    return undefined;
  }

  const polymorphic = 'relationTo' in field && Array.isArray(field.relationTo);
  const virtual = 'virtual' in field && Boolean(field.virtual);

  return polymorphic || virtual ? undefined : field;
}

function fieldPaths(fields: Field[], prefix = ''): string[] {
  return flattenTopLevelFields(fields).flatMap((field) => {
    if (!('name' in field) || !field.name) return [];

    const path = `${prefix}${field.name}`;

    return 'fields' in field ? [path, ...fieldPaths(field.fields, `${path}.`)] : [path];
  });
}

function normalizeSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * The fields every search box in the admin matches with "contains": `useAsTitle` plus the fields of
 * the collection's first lexical search index that has no field-level read access. Without one,
 * Payload's default applies (`useAsTitle`).
 */
export function getSearchableFields(collection: CollectionConfig): string[] | undefined {
  const nodes = getFieldNodes(collection.fields);
  const lexical = Object.values(collection.search ?? {})
    .map((index) => index.lexical)
    .find(
      (index) =>
        index && !index.fields.some((path) => nodes.get(path)?.some((node) => node.readGuarded)),
    );

  if (!lexical) return undefined;

  const title = collection.admin?.useAsTitle;

  return [...new Set([...(title ? [title] : []), ...lexical.fields])];
}

/** The field every board orders by: Payload's `orderable` `_order`. */
export const BOARD_ORDER_FIELD = '_order';

/** Whether a collection has a board view, and so needs Payload's `orderable`. */
export function hasBoardView(collection: CollectionConfig): boolean {
  return (collection.admin?.views ?? [DEFAULT_VIEW]).some((view) => view.type === 'board');
}

function resolveFieldPath(fields: Field[], path: string): (Field | TabAsField)[] | undefined {
  const [name, ...rest] = path.split('.');
  const field = flattenTopLevelFields(fields).find(
    (candidate) => 'name' in candidate && candidate.name === name,
  );

  if (!field) return undefined;
  if (rest.length === 0) return [field];
  if (field.type !== 'group' && field.type !== 'tab') return undefined;

  const inner = resolveFieldPath(field.fields, rest.join('.'));

  return inner && [field, ...inner];
}

function resolveDoneField(fields: Field[], path: string): Field | TabAsField | undefined {
  return resolveFieldPath(fields, path)?.at(-1);
}

function validateUseAsDone(collection: CollectionConfig): void {
  const path: unknown = collection.admin?.useAsDone;
  if (path === undefined) return;

  if (typeof path !== 'string' || resolveDoneField(collection.fields, path)?.type !== 'checkbox') {
    throw new Error(
      `[frogbot] Collection "${collection.slug}" admin.useAsDone "${path}" must name a checkbox field, top level or a dot path into a group.`,
    );
  }
}

function validateViewThumbnail(
  collection: CollectionConfig,
  view: CollectionView & { slug: string },
) {
  if (view.type !== 'board' && view.type !== 'gallery') return;
  const name: unknown = view.useAsThumbnail;
  if (name === undefined || name === false) return;

  const field =
    typeof name === 'string' && !name.includes('.')
      ? flattenTopLevelFields(collection.fields).find(
          (candidate) => 'name' in candidate && candidate.name === name,
        )
      : undefined;

  if (field?.type !== 'upload') {
    throw new InvalidConfiguration(
      `[frogbot] Collection "${collection.slug}" ${view.type} view "${view.slug}" has useAsThumbnail "${String(name)}", which must name a top-level upload field or be false.`,
    );
  }
}

/** The record panel's width bounds and default, in px. */
export const PANEL_WIDTH = { default: 560, max: 960, min: 400 } as const;

function validatePanel(collection: CollectionConfig): void {
  const panel: unknown = collection.admin?.panel;
  if (panel === undefined || panel === false) return;
  const name = `[frogbot] Collection "${collection.slug}" admin.panel`;

  if (!panel || typeof panel !== 'object' || Array.isArray(panel)) {
    throw new Error(`${name} must be false or an object.`);
  }

  const { properties, width } = panel as { properties?: unknown; width?: unknown };

  if (properties !== undefined) {
    if (!Array.isArray(properties)) {
      throw new Error(`${name}.properties must be an array of field names.`);
    }

    const seen: string[] = [];

    for (const path of properties as unknown[]) {
      const field =
        typeof path === 'string' ? resolveDoneField(collection.fields, path) : undefined;

      if (!field || !('name' in field) || field.type === 'tab') {
        throw new Error(
          `${name}.properties entry "${String(path)}" must name a field, top level or a dot path into a group or named tab.`,
        );
      }

      const entry = path as string;
      const repeated = seen.find(
        (other) =>
          other === entry || entry.startsWith(`${other}.`) || other.startsWith(`${entry}.`),
      );

      if (repeated !== undefined) {
        throw new Error(
          `${name}.properties entry "${entry}" repeats "${repeated}"; each field appears once.`,
        );
      }

      seen.push(entry);
    }
  }

  if (
    width !== undefined &&
    (typeof width !== 'number' ||
      !Number.isFinite(width) ||
      width < PANEL_WIDTH.min ||
      width > PANEL_WIDTH.max)
  ) {
    throw new Error(
      `${name}.width ${String(width)} must be a number from ${PANEL_WIDTH.min} to ${PANEL_WIDTH.max}.`,
    );
  }
}

function getConfigSummaryKind(
  collection: CollectionConfig,
  path: string,
): SummaryKind | 'guarded' | undefined {
  if (path === 'id') return 'other';

  if ((path === 'createdAt' || path === 'updatedAt') && collection.timestamps !== false) {
    return 'date';
  }

  const chain = resolveFieldPath(collection.fields, path);
  const field = chain?.at(-1);

  if (!chain || !field || !('name' in field)) return undefined;

  const isGuarded = chain.some(
    (step) => ('hidden' in step && step.hidden === true) || ('access' in step && step.access?.read),
  );

  if (isGuarded) return 'guarded';

  if ('virtual' in field && field.virtual) return 'other';

  if (field.type === 'number' && !field.hasMany) return 'number';

  return field.type === 'date' ? 'date' : 'other';
}

function validateSummary(collection: CollectionConfig, view: CollectionView & { slug: string }) {
  if (view.type !== 'list' || view.summary === undefined) return;

  const prefix = `[frogbot] Collection "${collection.slug}" list view "${view.slug}" summary`;

  if (!view.summary || typeof view.summary !== 'object' || Array.isArray(view.summary)) {
    throw new Error(`${prefix} must be an object of field paths to operations.`);
  }

  for (const [path, operation] of Object.entries(view.summary)) {
    const kind = getConfigSummaryKind(collection, path);

    if (!kind) throw new Error(`${prefix} names "${path}", which is not a field.`);

    if (kind === 'guarded') {
      throw new Error(
        `${prefix} names "${path}", which is hidden or has its own access.read, so it can't be totaled.`,
      );
    }

    if (!SUMMARY_OPERATIONS[kind].includes(operation)) {
      throw new Error(
        `${prefix} sets "${path}" to "${String(operation)}": a ${kind === 'other' ? 'field that is not a number or date' : `${kind} field`} takes ${SUMMARY_OPERATIONS[kind].join(', ')}.`,
      );
    }
  }
}

function validateEditable(collection: CollectionConfig, view: CollectionView & { slug: string }) {
  if (view.type !== 'list' || view.editable === undefined) return;

  const prefix = `[frogbot] Collection "${collection.slug}" list view "${view.slug}" editable`;
  const { editable } = view as { editable: unknown };

  if (typeof editable === 'boolean') return;

  if (!Array.isArray(editable) || editable.some((entry) => typeof entry !== 'string')) {
    throw new Error(`${prefix} must be true, false or an array of field names.`);
  }

  for (const path of editable as string[]) {
    const field = resolveFieldPath(collection.fields, path)?.at(-1);

    if (!field || !('name' in field)) {
      throw new Error(`${prefix} names "${path}", which is not a field.`);
    }

    if (getCellEditMode(field) === 'never') {
      throw new Error(
        `${prefix} names "${path}" (${getFieldKindType(field) ?? field.type}), which can't be edited in a cell. Remove it; people edit it in the record.`,
      );
    }
  }
}

function containsFunction(value: unknown): boolean {
  if (typeof value === 'function') return true;
  if (!value || typeof value !== 'object') return false;

  return Object.values(value).some(containsFunction);
}

function labelFor(type: CollectionView['type']): string {
  return type[0].toUpperCase() + type.slice(1);
}

const LIST_VIEW_COMPONENT = '@frogbotai/ui/admin/rsc#ListView';

const LIST_ROUTE_KEY = 'frogbotList';

const VIEW_COMPONENTS: Record<CollectionView['type'], string> = {
  board: '@frogbotai/ui/admin/rsc#BoardView',
  calendar: '@frogbotai/ui/admin/rsc#CalendarView',
  custom: '@frogbotai/ui/admin/rsc#CustomCollectionView',
  gallery: '@frogbotai/ui/admin/rsc#GalleryView',
  list: LIST_VIEW_COMPONENT,
  timeline: '@frogbotai/ui/admin/rsc#TimelineView',
};

function hasOwnField(field: Field): boolean {
  const admin = field.admin as
    | { components?: { Field?: unknown }; custom?: { frogbot?: { readOnlyField?: unknown } } }
    | undefined;

  return Boolean(admin?.components?.Field) && admin?.custom?.frogbot?.readOnlyField !== true;
}

function getNamedPaths(fields: Field[], prefix: string): string[] {
  return fields.flatMap((field): string[] => {
    if (field.type === 'tabs') return [];
    if ('name' in field && typeof field.name === 'string') return [`${prefix}${field.name}`];

    return 'fields' in field ? getNamedPaths(field.fields, prefix) : [];
  });
}

function getOwnFieldPaths(fields: Field[], prefix = ''): string[] {
  return fields.flatMap((field): string[] => {
    if (field.type === 'tabs') return [];

    const named = 'name' in field && typeof field.name === 'string' ? field.name : undefined;

    if (field.type === 'row' || field.type === 'collapsible') {
      return hasOwnField(field)
        ? getNamedPaths(field.fields, prefix)
        : getOwnFieldPaths(field.fields, prefix);
    }

    if (field.type === 'group') {
      if (named && hasOwnField(field)) return [`${prefix}${named}`];
      if (!named && hasOwnField(field)) return getNamedPaths(field.fields, prefix);

      return getOwnFieldPaths(field.fields, named ? `${prefix}${named}.` : prefix);
    }

    return named && hasOwnField(field) && !getFieldKindType(field) ? [`${prefix}${named}`] : [];
  });
}

export function compileCollectionViews({
  collection,
  onRuntimeViews,
}: {
  collection: CollectionConfig;
  onRuntimeViews?: (views: CollectionView[]) => void;
}): PayloadCollectionConfig['admin'] {
  const source = collection.admin;
  const configured = source?.views ?? [DEFAULT_VIEW];
  if (configured.length === 0) {
    throw new Error(`[frogbot] Collection "${collection.slug}" admin.views must not be empty.`);
  }

  const slugs = new Set<string>();
  const named = configured.map((view) => {
    const slug = normalizeSlug(view.slug ?? view.type);
    if (!slug) {
      throw new Error(`[frogbot] Collection "${collection.slug}" has a view with an invalid slug.`);
    }

    if (slugs.has(slug)) {
      throw new Error(
        `[frogbot] Collection "${collection.slug}" has duplicate normalized view slug "${slug}".`,
      );
    }

    if (slug === 'edit' || (slug === 'list' && view.type !== 'list')) {
      throw new Error(
        `[frogbot] Collection "${collection.slug}" view "${slug}" uses a reserved slug. FrogBot keeps "edit" for the record view and "list" for the list.`,
      );
    }

    slugs.add(slug);

    return { ...view, slug };
  });

  validateUseAsDone(collection);
  validatePanel(collection);

  const collectionPagination = (source as { pagination?: PaginationConfig } | undefined)
    ?.pagination;

  reportViewConfigProblems(
    findViewConfigProblems(collection, named, {
      defaultLimit: LIST_DEFAULT_LIMIT,
      listDefaultLimit: collectionPagination?.defaultLimit ?? LIST_DEFAULT_LIMIT,
    }),
  );

  const known = named.filter((view) => isKnownViewType(view.type));
  const views = known.length ? known : [{ ...DEFAULT_VIEW, slug: 'list' }];

  const fullPage = views.find((view) => view.type === 'custom' && view.shell === false);
  if (fullPage && views.length !== 1) {
    throw new Error(
      `[frogbot] Collection "${collection.slug}" custom views with shell: false must be the sole view.`,
    );
  }

  if (fullPage) {
    const shellOnly = (['beforeView', 'afterView', 'menuItems', 'toolbar'] as const).filter(
      (key) => fullPage.components?.[key] !== undefined,
    );

    if (shellOnly.length) {
      throw new Error(
        `[frogbot] Collection "${collection.slug}" view "${fullPage.slug}" sets shell: false, so ${shellOnly.join(', ')} would never render. Remove them or drop shell: false.`,
      );
    }
  }

  for (const view of views) {
    validateAdminIcon(view.icon);
    validateViewThumbnail(collection, view);
    validateSummary(collection, view);
    validateEditable(collection, view);

    if (containsFunction(view.filter)) {
      throw new Error(
        `[frogbot] Collection "${collection.slug}" view "${view.slug}" has a function filter. A view's filter is a plain Where object.`,
      );
    }

    if (
      (view.type === 'board' || view.type === 'list' || view.type === 'timeline') &&
      view.groupBy &&
      !resolveGroupByField(collection.fields, view.groupBy)
    ) {
      const order = view.groupBy.startsWith('-') ? '-' : '';
      const groupable = fieldPaths(collection.fields)
        .filter((path) => resolveGroupByField(collection.fields, path))
        .map((path) => `${order}${path}`);

      throw new Error(
        `[frogbot] Collection "${collection.slug}" ${view.type} view "${view.slug}" has an unsupported groupBy field "${view.groupBy}".${didYouMean(view.groupBy, groupable)}`,
      );
    }

    if (view.type === 'calendar' || view.type === 'timeline') {
      if (!view.start) {
        throw new Error(
          `[frogbot] Collection "${collection.slug}" ${view.type} view "${view.slug}" needs a start date field.`,
        );
      }

      for (const path of [view.start, view.end].filter((value): value is string =>
        Boolean(value),
      )) {
        if (resolveField(collection.fields, path)?.type !== 'date') {
          throw new Error(
            `[frogbot] Collection "${collection.slug}" ${view.type} view "${view.slug}" has a non-date field "${path}".`,
          );
        }
      }

      if (view.color) {
        const colorField = resolveField(collection.fields, view.color);
        if (colorField?.type !== 'select' && colorField?.type !== 'radio') {
          throw new Error(
            `[frogbot] Collection "${collection.slug}" ${view.type} view "${view.slug}" has an unsupported color field "${view.color}".`,
          );
        }
      }
    }
  }

  const listViews = views.filter((view) => view.type === 'list');
  if (new Set(listViews.map((view) => view.group ?? '')).size < listViews.length) {
    throw new Error(
      `[frogbot] Collection "${collection.slug}" supports only one list view per group.`,
    );
  }

  onRuntimeViews?.(views);

  const {
    components: authoredComponents,
    panel,
    useAsDone,
    views: _views,
    ...adminSource
  } = source ?? {};

  const { edit, panel: _panelComponents, ...componentSource } = authoredComponents ?? {};
  const ownFields = getOwnFieldPaths(collection.fields);
  const runtimeViews: Record<string, unknown> = {};
  const metadata: CollectionViewMetadata[] = [];

  for (const view of views) {
    const isDefault = view === views[0];
    const listKey = view.group ? `${LIST_ROUTE_KEY}-${view.slug}` : LIST_ROUTE_KEY;
    const key = isDefault ? 'list' : view.type === 'list' ? listKey : view.slug;
    const path = isDefault ? '' : `/${view.slug}`;
    const { access: _access, components, filter: _filter, icon: _icon, ...clientView } = view;
    const { component: _component, ...safeView } = clientView as typeof clientView & {
      component?: PayloadComponent;
    };

    metadata.push({
      ...safeView,
      label: view.label ?? labelFor(view.type),
      ...(view.type === 'board' ? { orderField: BOARD_ORDER_FIELD } : {}),
      path,
      slug: view.slug,
    });

    const actions = isDefault && components?.actions ? { actions: components.actions } : {};

    runtimeViews[key] = isDefault
      ? { Component: LIST_VIEW_COMPONENT, ...actions }
      : { Component: VIEW_COMPONENTS[view.type], exact: true, path };
  }

  const list = listViews.find((view) => !view.group) ?? listViews[0];
  const searchableFields = getSearchableFields(collection);
  const listComponents = list?.components;
  const components = {
    ...componentSource,
    ...(listComponents
      ? {
          afterList: listComponents.afterView,
          afterListTable: listComponents.afterTable,
          beforeList: listComponents.beforeView,
          beforeListTable: listComponents.beforeTable,
          listMenuItems: listComponents.menuItems,
        }
      : {}),
    ...(edit
      ? {
          edit: Object.fromEntries(Object.entries(edit).filter(([key]) => key !== 'views')),
        }
      : {}),
    views: {
      ...runtimeViews,
      ...(edit?.views ? { edit: edit.views } : {}),
    },
  };

  return {
    ...adminSource,
    ...(list?.defaultFields ? { defaultColumns: list.defaultFields } : {}),
    ...(list?.defaultSort ? { defaultSort: list.defaultSort } : {}),
    ...(list?.filter && (!list.group || list === views[0])
      ? { baseFilter: () => list.filter }
      : {}),
    pagination: {
      ...collectionPagination,
      ...list?.pagination,
      defaultLimit:
        list?.pagination?.defaultLimit ?? collectionPagination?.defaultLimit ?? LIST_DEFAULT_LIMIT,
    },
    ...(searchableFields ? { listSearchableFields: searchableFields } : {}),
    components,
    custom: {
      ...adminSource.custom,
      frogbot: {
        ...((adminSource.custom?.frogbot as Record<string, unknown> | undefined) ?? {}),
        panel:
          panel === false
            ? false
            : {
                ...(panel?.hidden ? { hidden: panel.hidden } : {}),
                ...(ownFields.length ? { ownFields } : {}),
                ...(panel?.properties ? { properties: panel.properties } : {}),
                width: panel?.width ?? PANEL_WIDTH.default,
              },
        ...(useAsDone ? { useAsDone } : {}),
        views: metadata,
      },
    },
  } as PayloadCollectionConfig['admin'];
}

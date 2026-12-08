import { InvalidConfiguration } from 'payload';

import type { CollectionConfig } from '../../collections/config/types.js';
import type { Field, TabAsField } from '../../fields/config/types.js';
import { flattenTopLevelFields } from '../../seams/config.js';
import type { CollectionView } from './types.js';

type View = CollectionView & { slug: string };

const SHARED_KEYS = [
  'access',
  'components',
  'defaultFields',
  'defaultSort',
  'filter',
  'icon',
  'label',
  'slug',
  'type',
];

const CARD_KEYS = ['thumbnailFit', 'useAsThumbnail'];

/** The keys each view type takes, besides the shared ones. */
export const VIEW_KEYS: Record<CollectionView['type'], readonly string[]> = {
  board: [...CARD_KEYS, 'collapsed', 'color', 'groupBy', 'pagination'],
  calendar: ['color', 'defaultMode', 'end', 'modes', 'snap', 'start'],
  custom: ['component', 'shell'],
  gallery: [...CARD_KEYS, 'pagination'],
  list: ['editable', 'groupBy', 'pagination', 'summary'],
  timeline: ['color', 'defaultMode', 'end', 'groupBy', 'modes', 'start'],
};

const SHARED_COMPONENTS = [
  'actions',
  'afterView',
  'beforeView',
  'menuItems',
  'NoResults',
  'toolbar',
];

/** The component slots each view type takes, besides the shared ones. */
export const VIEW_COMPONENT_KEYS: Record<CollectionView['type'], readonly string[]> = {
  board: ['afterColumns', 'beforeColumns', 'Card', 'ColumnHeader', 'Loading'],
  calendar: ['afterCalendar', 'beforeCalendar', 'Event', 'Loading'],
  custom: [],
  gallery: ['afterCards', 'beforeCards', 'Card'],
  list: ['afterTable', 'beforeTable'],
  timeline: ['afterTimeline', 'beforeTimeline', 'Bar', 'Loading'],
};

/** Keys that left the view vocabulary, with what to write instead. */
export const RETIRED: Record<string, string> = {
  scales: 'it is now `modes`, with `defaultMode` for the one a new user opens on',
  searchableFields:
    "search now uses the collection's `search` config: `useAsTitle` plus the fields of its first lexical index",
};

const MODES = ['day', 'week', 'month'];

/** The number of single-character edits between two strings. */
export function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);

  for (let row = 1; row <= a.length; row += 1) {
    const current = [row];

    for (let column = 1; column <= b.length; column += 1) {
      current[column] = Math.min(
        previous[column] + 1,
        current[column - 1] + 1,
        previous[column - 1] + (a[row - 1] === b[column - 1] ? 0 : 1),
      );
    }

    previous = current;
  }

  return previous[b.length];
}

/** " Did you mean "x"?" for the closest option at most two edits away, else nothing. */
export function didYouMean(value: string, options: readonly string[]): string {
  const best = options
    .map((option) => ({
      distance: editDistance(value.toLowerCase(), option.toLowerCase()),
      option,
    }))
    .filter(({ distance }) => distance <= 2)
    .sort((a, b) => a.distance - b.distance)[0];

  return best ? ` Did you mean "${best.option}"?` : '';
}

const UPLOAD_FIELDS = [
  'filename',
  'filesize',
  'height',
  'mimeType',
  'prefix',
  'thumbnailURL',
  'url',
  'variants',
  'width',
];

function authorshipNames({ authorship }: CollectionConfig): string[] {
  if (authorship === false) return [];
  if (authorship === true || authorship === undefined) return ['createdBy', 'updatedBy'];

  return [
    ...(authorship.createdBy === false ? [] : ['createdBy']),
    ...(authorship.updatedBy === false ? [] : ['updatedBy']),
  ];
}

function topLevelNames(collection: CollectionConfig): string[] {
  return [
    'id',
    ...(collection.timestamps === false ? [] : ['createdAt', 'updatedAt']),
    ...(collection.upload || collection.file ? UPLOAD_FIELDS : []),
    ...(collection.auth ? ['email', 'username'] : []),
    ...authorshipNames(collection),
    ...(collection.versions && typeof collection.versions === 'object' && collection.versions.drafts
      ? ['_status']
      : []),
    ...(collection.trash ? ['deletedAt'] : []),
    ...(collection.folders ? ['folder'] : []),
    ...flattenTopLevelFields(collection.fields, { keepPresentationalFields: true }).flatMap(
      (field) => ('name' in field && field.name ? [field.name] : []),
    ),
  ];
}

function findTopLevel(collection: CollectionConfig, name: string): Field | TabAsField | undefined {
  return flattenTopLevelFields(collection.fields).find(
    (field) => 'name' in field && field.name === name,
  );
}

function checkKeys(view: View, problems: string[], prefix: string) {
  const allowed = [...SHARED_KEYS, ...VIEW_KEYS[view.type]];

  for (const key of Object.keys(view)) {
    if (allowed.includes(key)) continue;

    const retired = RETIRED[key];

    problems.push(
      retired
        ? `${prefix} sets "${key}", which is gone: ${retired}.`
        : key === 'pagination'
          ? `${prefix} sets "pagination", which only list, board and gallery views use.`
          : `${prefix} has an unknown key "${key}".${didYouMean(key, allowed)}`,
    );
  }

  const components: unknown = view.components;

  if (!components || typeof components !== 'object') return;

  const slots = [...SHARED_COMPONENTS, ...VIEW_COMPONENT_KEYS[view.type]];

  for (const key of Object.keys(components)) {
    if (!slots.includes(key)) {
      problems.push(`${prefix} has an unknown component "${key}".${didYouMean(key, slots)}`);
    }
  }
}

function checkModes(view: View, problems: string[], prefix: string) {
  if (view.type !== 'calendar' && view.type !== 'timeline') return;

  const modes: unknown = view.modes;
  const listed = Array.isArray(modes) ? (modes as unknown[]) : undefined;

  if (
    modes !== undefined &&
    (!listed ||
      listed.length === 0 ||
      listed.some((mode) => !MODES.includes(mode as string)) ||
      new Set(listed).size !== listed.length)
  ) {
    problems.push(
      `${prefix} has modes ${JSON.stringify(modes)}; use a non-empty list of distinct ${MODES.map((mode) => `'${mode}'`).join(', ')}.`,
    );

    return;
  }

  const defaultMode: unknown = view.defaultMode;
  const options =
    (listed as string[] | undefined) ??
    (view.type === 'calendar' ? ['month', 'week', 'day'] : MODES);

  if (defaultMode !== undefined && !options.includes(defaultMode as string)) {
    problems.push(
      `${prefix} has defaultMode ${JSON.stringify(defaultMode)}, which is not one of its modes (${options.join(', ')}).${didYouMean(String(defaultMode), options)}`,
    );
  }
}

function checkFields(collection: CollectionConfig, view: View, problems: string[], prefix: string) {
  const names = topLevelNames(collection);

  for (const path of view.defaultFields ?? []) {
    const [name = ''] = String(path).split('.');

    if (!names.includes(name)) {
      problems.push(
        `${prefix} defaultFields names "${String(path)}", which is not a field.${didYouMean(name, names)}`,
      );
    }
  }
}

function checkPagination(view: View, problems: string[], prefix: string, fallback: number) {
  if (!('pagination' in view) || !view.pagination) return;

  const { defaultLimit, limits } = view.pagination as { defaultLimit?: unknown; limits?: unknown };
  const isCount = (value: unknown) => Number.isInteger(value) && (value as number) > 0;

  if (defaultLimit !== undefined && !isCount(defaultLimit)) {
    problems.push(`${prefix} pagination.defaultLimit must be a whole number above 0.`);
  }

  if (limits === undefined) return;

  if (!Array.isArray(limits) || limits.length === 0 || !limits.every(isCount)) {
    problems.push(`${prefix} pagination.limits must be a list of whole numbers above 0.`);

    return;
  }

  const opening = defaultLimit ?? fallback;

  if (!limits.includes(opening)) {
    problems.push(
      `${prefix} pagination.limits ${JSON.stringify(limits)} must include the page size it opens at, ${String(opening)}${defaultLimit === undefined ? ' (the default); set defaultLimit to one of them' : ''}.`,
    );
  }
}

function checkCollapsed(
  collection: CollectionConfig,
  view: View,
  problems: string[],
  prefix: string,
) {
  if (view.type !== 'board' || view.collapsed === undefined) return;

  const collapsed: unknown = view.collapsed;

  if (!Array.isArray(collapsed) || collapsed.some((value) => typeof value !== 'string')) {
    problems.push(`${prefix} collapsed must be a list of column values.`);

    return;
  }

  const field = view.groupBy ? findTopLevel(collection, view.groupBy) : undefined;

  if (field?.type !== 'select' && field?.type !== 'radio') return;

  const values = field.options.map((option) =>
    typeof option === 'string' ? option : option.value,
  );

  for (const value of collapsed as string[]) {
    if (!values.includes(value)) {
      problems.push(
        `${prefix} collapsed names "${value}", which is not a "${field.name}" value (${values.join(', ')}).${didYouMean(value, values)}`,
      );
    }
  }
}

function checkColor(collection: CollectionConfig, view: View, problems: string[], prefix: string) {
  if (view.type !== 'board' || !view.color) return;

  const field = findTopLevel(collection, view.color);

  if (field?.type !== 'select' && field?.type !== 'radio') {
    problems.push(
      `${prefix} has color "${view.color}", which must name a top-level select or radio field.${didYouMean(view.color, topLevelNames(collection))}`,
    );
  }
}

function checkPanel(collection: CollectionConfig, problems: string[]) {
  const panel = collection.admin?.panel;

  if (!panel || !panel.hidden) return;

  const prefix = `[frogbot] Collection "${collection.slug}" admin.panel.hidden`;
  const hidden: unknown = panel.hidden;

  if (!Array.isArray(hidden) || hidden.some((path) => typeof path !== 'string')) {
    problems.push(`${prefix} must be a list of field names.`);

    return;
  }

  const names = topLevelNames(collection).filter((name) => name !== 'id');

  for (const path of hidden as string[]) {
    const [name = ''] = path.split('.');

    if (!names.includes(name)) {
      problems.push(`${prefix} names "${path}", which is not a field.${didYouMean(name, names)}`);
    } else if (panel.properties?.includes(path)) {
      problems.push(`${prefix} names "${path}", which admin.panel.properties also lists.`);
    }
  }
}

/**
 * The problems in a collection's view and panel config that TypeScript can't catch in a JS config
 * or a cast: unknown and retired keys, modes, field names, page sizes, collapsed columns and panel
 * fields, each with a "Did you mean" where one is close.
 */
export function findViewConfigProblems(
  collection: CollectionConfig,
  views: View[],
  { defaultLimit }: { defaultLimit: number },
): string[] {
  const problems: string[] = [];

  for (const view of views) {
    const prefix = `[frogbot] Collection "${collection.slug}" ${view.type} view "${view.slug}"`;

    checkKeys(view, problems, prefix);
    checkModes(view, problems, prefix);
    checkFields(collection, view, problems, prefix);
    checkPagination(view, problems, prefix, view.type === 'gallery' ? 25 : defaultLimit);
    checkCollapsed(collection, view, problems, prefix);
    checkColor(collection, view, problems, prefix);
  }

  checkPanel(collection, problems);

  return problems;
}

/** Fails startup in development and warns in production, so a typo never takes a live app down. */
export function reportViewConfigProblems(
  problems: string[],
  production = process.env.NODE_ENV === 'production',
): void {
  if (!problems.length) return;
  if (!production) throw new InvalidConfiguration(problems.join('\n'));

  for (const problem of problems) {
    // eslint-disable-next-line no-console -- config warnings go to the terminal
    console.warn(problem);
  }
}

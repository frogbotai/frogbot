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
  'group',
  'hideCreate',
  'icon',
  'label',
  'slug',
  'type',
];

const CARD_KEYS = ['thumbnailFit', 'useAsThumbnail'];

/** The keys each view type takes, besides the shared ones. */
export const VIEW_KEYS: Record<CollectionView['type'], readonly string[]> = {
  board: [...CARD_KEYS, 'collapsed', 'color', 'groupBy', 'inlineAdd', 'pagination'],
  calendar: [
    'color',
    'defaultDuration',
    'defaultMode',
    'end',
    'hourHeight',
    'modes',
    'snap',
    'start',
    'workHours',
  ],
  custom: ['component', 'shell'],
  gallery: [...CARD_KEYS, 'pagination'],
  list: ['color', 'editable', 'groupBy', 'inlineAdd', 'pagination', 'rowHeight', 'summary'],
  timeline: ['collapsed', 'color', 'defaultMode', 'end', 'groupBy', 'modes', 'start'],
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
  'focalX',
  'focalY',
  'height',
  'mimeType',
  'original',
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

function authNames({ auth }: CollectionConfig): string[] {
  if (!auth) return [];

  const options = auth === true ? {} : auth;

  return [
    'email',
    'username',
    ...(options.verify ? ['_verified'] : []),
    ...((options.maxLoginAttempts ?? 5) > 0 ? ['loginAttempts', 'lockUntil'] : []),
  ];
}

const NESTING_BUILT_INS = ['createdBy', 'folder', 'original', 'updatedBy', 'variants'];

function builtInNames(collection: CollectionConfig): string[] {
  return [
    'id',
    ...(collection.timestamps === false ? [] : ['createdAt', 'updatedAt']),
    ...(collection.upload || collection.file ? UPLOAD_FIELDS : []),
    ...authNames(collection),
    ...authorshipNames(collection),
    ...(collection.versions && typeof collection.versions === 'object' && collection.versions.drafts
      ? ['_status']
      : []),
    ...(collection.trash ? ['deletedAt'] : []),
    ...(collection.folders ? ['folder'] : []),
  ];
}

function namedFields(fields: Field[]): (Field | TabAsField)[] {
  return flattenTopLevelFields(fields, { keepPresentationalFields: true }).filter(
    (field) => 'name' in field && Boolean(field.name),
  );
}

function nameOf(field: Field | TabAsField): string {
  return 'name' in field && field.name ? field.name : '';
}

type PathMatch = { field?: Field | TabAsField; ok: true } | { names: string[]; ok: false };

function matchPath(
  collection: CollectionConfig,
  path: string,
  { builtIns = builtInNames(collection), throughRelations = false } = {},
): PathMatch {
  const [first = '', ...rest] = path.split('.');
  const top = namedFields(collection.fields).find((candidate) => nameOf(candidate) === first);

  if (!top) {
    const builtIn = builtIns.includes(first);

    return builtIn && (rest.length === 0 || NESTING_BUILT_INS.includes(first))
      ? { ok: true }
      : {
          names: [...builtIns, ...namedFields(collection.fields).map(nameOf)],
          ok: false,
        };
  }

  let field: Field | TabAsField = top;

  for (const [index, segment] of rest.entries()) {
    if (throughRelations && (field.type === 'relationship' || field.type === 'upload')) {
      return { field, ok: true };
    }

    const parent = [first, ...rest.slice(0, index)].join('.');
    const children: (Field | TabAsField)[] = 'fields' in field ? namedFields(field.fields) : [];
    const next: Field | TabAsField | undefined = children.find(
      (candidate) => nameOf(candidate) === segment,
    );

    if (!next) return { names: children.map((child) => `${parent}.${nameOf(child)}`), ok: false };

    field = next;
  }

  return { field, ok: true };
}

function notAField(match: PathMatch, path: string): string {
  return match.ok ? '' : `, which is not a field.${didYouMean(path, match.names)}`;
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
  const known = view.type === 'timeline' ? [...MODES, 'quarter'] : MODES;

  if (
    modes !== undefined &&
    (!listed ||
      listed.length === 0 ||
      listed.some((mode) => !known.includes(mode as string)) ||
      new Set(listed).size !== listed.length)
  ) {
    problems.push(
      `${prefix} has modes ${JSON.stringify(modes)}; use a non-empty list of distinct ${known.map((mode) => `'${mode}'`).join(', ')}.`,
    );

    return;
  }

  const defaultMode: unknown = view.defaultMode;
  const options =
    (listed as string[] | undefined) ??
    (view.type === 'calendar' ? ['month', 'week', 'day'] : MODES);

  const auto = view.type === 'timeline' && defaultMode === 'auto';

  if (defaultMode !== undefined && !auto && !options.includes(defaultMode as string)) {
    problems.push(
      `${prefix} has defaultMode ${JSON.stringify(defaultMode)}, which is not one of its modes (${options.join(', ')}). Add it to modes or pick one of them.${didYouMean(String(defaultMode), options)}`,
    );
  }
}

function checkTiming(view: View, problems: string[], prefix: string) {
  if (view.type !== 'calendar') return;

  const { defaultDuration, snap, workHours } = view as {
    defaultDuration?: unknown;
    snap?: unknown;
    workHours?: { end?: unknown; start?: unknown };
  };

  const isMinutes = (value: unknown, least: number) =>
    Number.isInteger(value) && (value as number) >= least;

  const isHour = (value: unknown): value is number =>
    typeof value === 'number' && value >= 0 && value <= 24;

  if (
    workHours !== undefined &&
    !(isHour(workHours?.start) && isHour(workHours.end) && workHours.start < workHours.end)
  ) {
    problems.push(
      `${prefix} has workHours ${JSON.stringify(workHours)}; use hours from 0 to 24, with start before end.`,
    );
  }

  if (snap !== undefined && !isMinutes(snap, 1)) {
    problems.push(
      `${prefix} has snap ${JSON.stringify(snap)}; use a whole number of minutes above 0.`,
    );

    return;
  }

  if (snap !== undefined && 60 % (snap as number) !== 0) {
    problems.push(
      `${prefix} has snap ${JSON.stringify(snap)}; use a whole number of minutes that divides 60.`,
    );

    return;
  }

  const step = (snap as number | undefined) ?? 15;

  if (defaultDuration !== undefined && !isMinutes(defaultDuration, step)) {
    problems.push(
      `${prefix} has defaultDuration ${JSON.stringify(defaultDuration)}; use whole minutes of at least its snap (${step}).`,
    );
  }
}

function checkFields(collection: CollectionConfig, view: View, problems: string[], prefix: string) {
  for (const path of view.defaultFields ?? []) {
    const match = matchPath(collection, String(path), { throughRelations: true });

    if (!match.ok) {
      problems.push(
        `${prefix} defaultFields names "${String(path)}"${notAField(match, String(path))}`,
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

function columnValues(field: Field | TabAsField | undefined): string[] | undefined {
  if (field?.type === 'checkbox') return ['true', 'false'];
  if (field?.type !== 'select' && field?.type !== 'radio') return undefined;

  return field.options.map((option) => (typeof option === 'string' ? option : option.value));
}

function checkCollapsed(
  collection: CollectionConfig,
  view: View,
  problems: string[],
  prefix: string,
) {
  if ((view.type !== 'board' && view.type !== 'timeline') || view.collapsed === undefined) return;

  const collapsed: unknown = view.collapsed;
  const unit = view.type === 'board' ? 'column' : 'band';

  if (!Array.isArray(collapsed) || collapsed.some((value) => typeof value !== 'string')) {
    problems.push(`${prefix} collapsed must be a list of ${unit} values.`);

    return;
  }

  if (!view.groupBy) {
    problems.push(`${prefix} collapsed needs groupBy, because only grouped ${unit}s can fold.`);

    return;
  }

  const match = matchPath(collection, view.groupBy);

  if (!match.ok || !match.field) return;

  const values = columnValues(match.field);

  if (!values) {
    problems.push(
      `${prefix} collapsed only works when groupBy is a select, radio or checkbox field.`,
    );

    return;
  }

  for (const value of collapsed as string[]) {
    if (!values.includes(value)) {
      problems.push(
        `${prefix} collapsed names "${value}", which is not a "${view.groupBy}" value (${values.join(', ')}).${didYouMean(value, values)}`,
      );
    }
  }
}

function checkColor(collection: CollectionConfig, view: View, problems: string[], prefix: string) {
  if ((view.type !== 'board' && view.type !== 'list') || !view.color) return;

  const match = matchPath(collection, view.color, { builtIns: [] });

  if (match.ok && (match.field?.type === 'select' || match.field?.type === 'radio')) return;

  problems.push(
    `${prefix} has color "${view.color}", which must name a select or radio field.${match.ok ? '' : didYouMean(view.color, match.names)}`,
  );
}

function checkRowHeight(view: View, problems: string[], prefix: string) {
  if (view.type !== 'list' || view.rowHeight === undefined) return;

  const { rowHeight } = view as { rowHeight: unknown };

  if (rowHeight === 'compact' || rowHeight === 'default' || rowHeight === 'tall') return;
  if (typeof rowHeight === 'number' && Number.isFinite(rowHeight)) return;

  problems.push(
    `${prefix} has rowHeight ${JSON.stringify(rowHeight)}, which must be 'compact', 'default', 'tall' or a number of pixels.`,
  );
}

function checkInlineAdd(view: View, problems: string[], prefix: string) {
  if (view.type !== 'board' && view.type !== 'list') return;

  const { inlineAdd } = view as { inlineAdd?: unknown };

  if (inlineAdd === undefined || inlineAdd === false) return;

  problems.push(
    `${prefix} has inlineAdd ${JSON.stringify(inlineAdd)}, which can only be false; leave it out to keep inline add on.`,
  );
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

  const builtIns = builtInNames(collection).filter((name) => name !== 'id');

  for (const path of hidden as string[]) {
    const match = matchPath(collection, path, { builtIns });

    if (!match.ok) {
      problems.push(`${prefix} names "${path}"${notAField(match, path)}`);
    } else if (panel.properties?.includes(path)) {
      problems.push(`${prefix} names "${path}", which admin.panel.properties also lists.`);
    }
  }
}

/** Whether a view's `type` is one FrogBot knows, so a typo in a JS config never reaches a lookup. */
export function isKnownViewType(type: unknown): type is CollectionView['type'] {
  return typeof type === 'string' && Object.prototype.hasOwnProperty.call(VIEW_KEYS, type);
}

/**
 * The problems in a collection's view and panel config that TypeScript can't catch in a JS config
 * or a cast: unknown view types, unknown and retired keys, modes, work hours, field names, page sizes, collapsed columns, inlineAdd and panel
 * fields, each with a "Did you mean" where one is close.
 */
export function findViewConfigProblems(
  collection: CollectionConfig,
  views: View[],
  {
    defaultLimit,
    listDefaultLimit = defaultLimit,
  }: { defaultLimit: number; listDefaultLimit?: number },
): string[] {
  const problems: string[] = [];

  for (const view of views) {
    const prefix = `[frogbot] Collection "${collection.slug}" ${String(view.type)} view "${view.slug}"`;

    if (!isKnownViewType(view.type)) {
      problems.push(
        `${prefix} has an unknown type "${String(view.type)}".${didYouMean(String(view.type), Object.keys(VIEW_KEYS))}`,
      );

      continue;
    }

    const opening =
      view.type === 'gallery' ? 25 : view.type === 'list' ? listDefaultLimit : defaultLimit;

    if (view.group !== undefined && (typeof view.group !== 'string' || !view.group.trim())) {
      problems.push(`${prefix} group must be a nonempty title.`);
    }

    if (view.hideCreate !== undefined && typeof view.hideCreate !== 'boolean') {
      problems.push(`${prefix} hideCreate must be a boolean.`);
    }

    checkKeys(view, problems, prefix);
    checkModes(view, problems, prefix);
    checkTiming(view, problems, prefix);
    checkFields(collection, view, problems, prefix);
    checkPagination(view, problems, prefix, opening);
    checkCollapsed(collection, view, problems, prefix);
    checkColor(collection, view, problems, prefix);
    checkRowHeight(view, problems, prefix);
    checkInlineAdd(view, problems, prefix);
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

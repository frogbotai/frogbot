import type { IconNode } from '../../../icons/types.js';

/** The view's starting sort and grouping, which the toolbar's clear buttons return to. */
export type ViewDefaults = {
  groupBy?: string;
  /** A board always groups, so any grouping it shows is its own and nothing to clear. */
  groupRequired?: boolean;
  sort?: string;
};

/** What the toolbar shows as active: the filter count, the first sort field and the grouping. */
export type ToolbarState = {
  filters: number;
  group?: string;
  sort?: string;
};

/** A sort as Payload's query holds it, `-dueDate,title` or a list, as one comma-joined string. */
export function sortString(sort: unknown): string {
  if (Array.isArray(sort)) return sort.filter((item) => typeof item === 'string').join(',');

  return typeof sort === 'string' ? sort : '';
}

/**
 * The toolbar's active state. A sort or grouping counts only while it differs from the view's own,
 * and a manual order is no sort, so a board in its own order shows nothing.
 */
export function toolbarState({
  defaults = {},
  filters,
  groupBy,
  manualField,
  sort,
}: {
  defaults?: ViewDefaults;
  filters: number;
  groupBy?: string;
  manualField?: string;
  sort?: unknown;
}): ToolbarState {
  const current = sortString(sort);
  const first = current.split(',')[0]?.replace(/^-/, '');
  const group = groupBy?.replace(/^-/, '');
  const ownGroup = defaults.groupBy?.replace(/^-/, '') ?? '';

  return {
    filters,
    ...(group && group !== ownGroup && !(defaults.groupRequired && !ownGroup) ? { group } : {}),
    ...(first && current !== manualField && current !== sortString(defaults.sort)
      ? { sort: first }
      : {}),
  };
}

/** An icon as a CSS `url()`, for a mask on a button whose markup Payload owns. */
export function iconMask(node: IconNode, viewBox = '0 0 20 20'): string {
  const children = node
    .map(([tag, attrs]) => {
      const attributes = Object.entries(attrs)
        .filter(([name]) => name !== 'key')
        .map(
          ([name, value]) => `${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${value}"`,
        )
        .join(' ');

      return `<${tag} ${attributes}/>`;
    })
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" fill="none" stroke="black" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${children}</svg>`;

  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

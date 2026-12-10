import { describe, expect, it } from 'vitest';

import {
  iconMask,
  sortString,
  toolbarState,
} from '../../../../../packages/ui/src/admin/views/controls/toolbarState.js';

describe('toolbarState', () => {
  it('shows nothing for a view in its own state', () => {
    expect(
      toolbarState({
        defaults: { groupBy: 'status', sort: '-dueDate' },
        filters: 0,
        groupBy: 'status',
        sort: '-dueDate',
      }),
    ).toEqual({ filters: 0 });
  });

  it('names the first sort field without its direction, and counts filters', () => {
    expect(toolbarState({ filters: 2, sort: '-dueDate,title' })).toEqual({
      filters: 2,
      sort: 'dueDate',
    });
    expect(toolbarState({ filters: 0, sort: ['title', '-createdAt'] })).toEqual({
      filters: 0,
      sort: 'title',
    });
  });

  it('treats the manual order and the view sort given as a list as no sort', () => {
    expect(toolbarState({ filters: 0, manualField: '_order', sort: '_order' })).toEqual({
      filters: 0,
    });
    expect(
      toolbarState({
        defaults: { sort: sortString(['-dueDate', 'title']) },
        filters: 0,
        sort: '-dueDate,title',
      }),
    ).toEqual({ filters: 0 });
  });

  it('shows a grouping that differs from the view, but not a board grouping it picked itself', () => {
    expect(
      toolbarState({ defaults: { groupBy: 'status' }, filters: 0, groupBy: '-assignee' }),
    ).toEqual({ filters: 0, group: 'assignee' });
    expect(toolbarState({ filters: 0, groupBy: 'assignee' })).toEqual({
      filters: 0,
      group: 'assignee',
    });
    expect(
      toolbarState({ defaults: { groupRequired: true }, filters: 0, groupBy: 'assignee' }),
    ).toEqual({ filters: 0 });
    expect(
      toolbarState({
        defaults: { groupBy: 'status', groupRequired: true },
        filters: 0,
        groupBy: 'priority',
      }),
    ).toEqual({ filters: 0, group: 'priority' });
  });
});

describe('iconMask', () => {
  it('turns an icon into an encoded SVG url with kebab-case attributes', () => {
    const mask = iconMask([['path', { d: 'M1 1H2', strokeLinecap: 'round' }]]);

    expect(mask.startsWith('url("data:image/svg+xml,')).toBe(true);
    expect(decodeURIComponent(mask)).toContain('<path d="M1 1H2" stroke-linecap="round"/>');
  });
});

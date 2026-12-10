import { describe, expect, it, vi } from 'vitest';

import { aiField } from '../../../../../packages/frogbot/src/fields/baseFields/ai/index.js';
import {
  buildBoardReorderBody,
  describeBoardSort,
  getBoardCardColumns,
  getBoardGroupBy,
  getBoardPreferenceKey,
  getBoardPreferenceUpdate,
  getPath,
  isBoardOrderField,
  parseSort,
  resolveBoardColumnPreferences,
  resolveBoardGroupBy,
  resolveBoardSort,
  serializeSort,
  setPath,
  syncSortRows,
} from '../../../../../packages/ui/src/admin/views/Board/data.js';
import { resolveActiveViewSlug } from '../../../../../packages/ui/src/admin/views/Board/resolveActiveView.js';
import {
  buildGroupWhere,
  getGroupKey,
} from '../../../../../packages/ui/src/admin/views/groups/keys.js';
import {
  resolveGroupField,
  resolveGroups,
} from '../../../../../packages/ui/src/admin/views/groups/resolve.js';

describe('collection board', () => {
  it('identifies hidden order fields for sort-option filtering', () => {
    expect(isBoardOrderField('_order')).toBe(true);
    expect(isBoardOrderField('_order_by_stage')).toBe(true);
    expect(isBoardOrderField('priority')).toBe(false);
  });

  it('builds Payload reorder requests from positional neighbours', () => {
    expect(
      buildBoardReorderBody({
        before: true,
        collectionSlug: 'posts',
        orderField: '_order_board',
        rowId: 1,
        target: { id: 2, _order_board: 'a0' },
      }),
    ).toEqual({
      collectionSlug: 'posts',
      docsToMove: ['1'],
      newKeyWillBe: 'greater',
      orderableFieldName: '_order_board',
      target: { id: '2', key: 'a0' },
    });
  });

  it('resolves repeated board instances by slug and route path', () => {
    const views = [
      { path: '/planning', slug: 'planning' },
      { path: '/archive', slug: 'archive' },
    ];

    expect(resolveActiveViewSlug({ viewType: 'archive', views })).toBe('archive');
    expect(
      resolveActiveViewSlug({ routeSegments: ['collections', 'posts', 'planning'], views }),
    ).toBe('planning');
  });

  it('resolves select columns in option order', async () => {
    const field = {
      name: 'stage',
      type: 'select',
      options: [
        { label: 'Review', value: 'review' },
        { label: 'Done', value: 'done' },
      ],
    } as never;

    await expect(
      resolveGroups({ collectionSlug: 'posts', field, path: 'stage', req: {} as never }),
    ).resolves.toEqual([
      { key: 'string:review', kind: 'option', label: 'Review', value: 'review' },
      { key: 'string:done', kind: 'option', label: 'Done', value: 'done' },
    ]);
  });

  it('colours select columns, with gray for uncoloured options', async () => {
    const field = {
      name: 'stage',
      type: 'select',
      admin: { custom: { frogbot: { optionColors: { done: 'green' } } } },
      options: [
        { label: 'Backlog', value: 'backlog' },
        { color: 'green', label: 'Done', value: 'done' },
        'archived',
        'constructor',
      ],
    } as never;

    const columns = await resolveGroups({
      collectionSlug: 'posts',
      field,
      path: 'stage',
      req: {} as never,
    });

    expect(columns).toStrictEqual([
      { color: 'gray', key: 'string:backlog', kind: 'option', label: 'Backlog', value: 'backlog' },
      { color: 'green', key: 'string:done', kind: 'option', label: 'Done', value: 'done' },
      {
        color: 'gray',
        key: 'string:archived',
        kind: 'option',
        label: 'archived',
        value: 'archived',
      },
      {
        color: 'gray',
        key: 'string:constructor',
        kind: 'option',
        label: 'constructor',
        value: 'constructor',
      },
    ]);
  });

  it('resolves access-controlled relationship columns with useAsTitle', async () => {
    const findDistinct = vi.fn().mockResolvedValue({ values: [{ stage: { id: 1, name: 'One' } }] });
    const req = {
      collectionConfig: { slug: 'posts' },
      payload: {
        config: {
          admin: { dateFormat: 'MMM d, yyyy' },
          collections: [{ slug: 'stages', admin: { useAsTitle: 'name' } }],
        },
        findDistinct,
      },
    } as never;

    await expect(
      resolveGroups({
        collectionSlug: 'posts',
        field: { name: 'stage', type: 'relationship', relationTo: 'stages' } as never,
        path: 'stage',
        req,
      }),
    ).resolves.toEqual([{ key: 'number:1', kind: 'relation', label: 'One', value: 1 }]);
    expect(findDistinct).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'posts', field: 'stage', overrideAccess: false, req }),
    );
  });

  it('resolves arbitrary scalar columns without coercing raw values', async () => {
    const findDistinct = vi.fn().mockResolvedValue({
      values: [{ priority: 2 }, { priority: false }],
    });

    const req = {
      collectionConfig: { slug: 'posts' },
      i18n: { t: (key: string) => key },
      payload: {
        config: { admin: { dateFormat: 'MMM d, yyyy' }, collections: [] },
        findDistinct,
      },
    } as never;

    await expect(
      resolveGroups({
        collectionSlug: 'posts',
        field: { name: 'priority', type: 'number' } as never,
        path: 'priority',
        req,
      }),
    ).resolves.toEqual([
      { key: 'number:2', label: '2', value: 2 },
      { key: 'boolean:false', label: 'false', value: false },
    ]);
  });

  it('resolves nested fields and constructs nested update data', () => {
    const fields = [
      { name: 'workflow', type: 'group', fields: [{ name: 'stage', type: 'select' }] },
    ] as never;

    expect(resolveGroupField(fields, 'workflow.stage')).toMatchObject({ name: 'stage' });
    expect(setPath('workflow.stage', 'done')).toEqual({ workflow: { stage: 'done' } });
    expect(getPath({ workflow: { stage: 'done' } }, 'workflow.stage')).toBe('done');
  });

  it('accepts the GroupByBuilder field types and rejects unsupported fields', () => {
    const fields = [
      { name: 'tags', type: 'select', hasMany: true, options: [] },
      { name: 'owners', type: 'relationship', hasMany: true, relationTo: 'users' },
      { name: 'title', type: 'text' },
      { name: 'content', type: 'richText' },
    ] as never;

    expect(resolveGroupField(fields, 'tags')).toMatchObject({ name: 'tags' });
    expect(resolveGroupField(fields, 'owners')).toMatchObject({ name: 'owners' });
    expect(resolveGroupField(fields, 'title')).toMatchObject({ name: 'title' });
    expect(resolveGroupField(fields, 'content')).toBeUndefined();
  });

  it('resolves group fields inside rows, collapsibles, unnamed groups and tabs', () => {
    const fields = [
      { type: 'row', fields: [{ name: 'status', type: 'select', options: [] }] },
      {
        type: 'collapsible',
        label: 'Flow',
        fields: [{ name: 'stage', type: 'select', options: [] }],
      },
      { type: 'group', fields: [{ name: 'priority', type: 'radio', options: [] }] },
      {
        name: 'workflow',
        type: 'group',
        fields: [{ type: 'row', fields: [{ name: 'stage', type: 'select', options: [] }] }],
      },
      {
        type: 'tabs',
        tabs: [
          { label: 'Kind', fields: [{ name: 'kind', type: 'select', options: [] }] },
          { name: 'meta', fields: [{ name: 'status', type: 'select', options: [] }] },
        ],
      },
    ] as never;

    expect(resolveGroupField(fields, 'status')).toMatchObject({ name: 'status' });
    expect(resolveGroupField(fields, 'stage')).toMatchObject({ name: 'stage' });
    expect(resolveGroupField(fields, 'priority')).toMatchObject({ name: 'priority' });
    expect(resolveGroupField(fields, 'kind')).toMatchObject({ name: 'kind' });
    expect(resolveGroupField(fields, 'workflow.stage')).toMatchObject({ name: 'stage' });
    expect(resolveGroupField(fields, 'meta.status')).toMatchObject({ name: 'status' });
  });

  it('resolves an AI select inside its row and its option columns in order', async () => {
    const fields = [
      { name: 'notes', type: 'text' },
      aiField({
        name: 'type',
        inputs: ['notes'],
        prompt: 'Classify.',
        options: [{ label: 'Bug', value: 'bug' }, 'feature', 'question'],
      }),
    ] as never;

    const field = resolveGroupField(fields, 'type');

    expect(field).toMatchObject({ name: 'type', type: 'select' });

    await expect(
      resolveGroups({
        collectionSlug: 'tasks',
        field: field as never,
        path: 'type',
        req: {} as never,
      }),
    ).resolves.toEqual([
      { key: 'string:bug', kind: 'option', label: 'Bug', value: 'bug' },
      { key: 'string:feature', kind: 'option', label: 'feature', value: 'feature' },
      { key: 'string:question', kind: 'option', label: 'question', value: 'question' },
    ]);
  });

  it('rejects unsupported and presentational fields inside a row', () => {
    const fields = [
      {
        type: 'row',
        fields: [
          { name: 'content', type: 'richText' },
          { name: 'status', type: 'ui', admin: { components: { Field: './Status#Status' } } },
        ],
      },
    ] as never;

    expect(resolveGroupField(fields, 'content')).toBeUndefined();
    expect(resolveGroupField(fields, 'status')).toBeUndefined();
  });

  it('strips direction only from the selected field path', () => {
    expect(getBoardGroupBy('-workflow.stage')).toBe('workflow.stage');
    expect(getBoardGroupBy('workflow.stage')).toBe('workflow.stage');
  });

  it('resolves groupBy from URL, preference, then board configuration', () => {
    expect(
      resolveBoardGroupBy({
        configuredGroupBy: 'configured',
        hasQueryGroupBy: true,
        preferenceGroupBy: 'saved',
        queryGroupBy: '-query',
      }),
    ).toBe('-query');
    expect(
      resolveBoardGroupBy({
        configuredGroupBy: 'configured',
        hasQueryGroupBy: false,
        preferenceGroupBy: '-saved',
      }),
    ).toBe('-saved');
    expect(resolveBoardGroupBy({ configuredGroupBy: 'configured', hasQueryGroupBy: false })).toBe(
      'configured',
    );
    expect(
      resolveBoardGroupBy({
        configuredGroupBy: 'configured',
        hasQueryGroupBy: true,
        queryGroupBy: '',
      }),
    ).toBe('');
  });

  it('parses and serializes board sort rows', () => {
    const rows = [
      { direction: 'asc' as const, field: 'stage' },
      { direction: 'desc' as const, field: 'priority' },
    ];

    expect(parseSort('stage,-priority')).toEqual(rows);
    expect(parseSort(['stage', '-priority'])).toEqual(rows);
    expect(parseSort('')).toEqual([]);
    expect(serializeSort(rows)).toBe('stage,-priority');
  });

  it('says how a sorted board is sorted: one field with its direction, or how many', () => {
    const label = (field: string) => ({ due: 'Due date' })[field] ?? field;

    expect(describeBoardSort(parseSort('due'), label)).toBe('Sorted by Due date ↑');
    expect(describeBoardSort(parseSort('-due'), label)).toBe('Sorted by Due date ↓');
    expect(describeBoardSort(parseSort('due,-title'), label)).toBe('Sorted by 2 fields');
    expect(describeBoardSort([], label)).toBeUndefined();
  });

  it('synchronizes external sort while preserving unsaved empty rows', () => {
    const empty = { direction: 'asc' as const, field: '' };
    const rows = [{ direction: 'asc' as const, field: 'stage' }, empty];

    expect(syncSortRows(rows, 'stage')).toBe(rows);
    expect(syncSortRows(rows, '-priority')).toEqual([
      { direction: 'desc', field: 'priority' },
      empty,
    ]);
  });

  it('resolves sort from URL, preference, then board configuration', () => {
    expect(
      resolveBoardSort({
        defaultSort: ['configured', '-createdAt'],
        preferenceSort: 'saved',
        querySort: ['query', '-priority'],
      }),
    ).toBe('query,-priority');
    expect(resolveBoardSort({ defaultSort: 'configured', preferenceSort: '-saved' })).toBe(
      '-saved',
    );
    expect(resolveBoardSort({ defaultSort: ['configured', '-createdAt'] })).toBe(
      'configured,-createdAt',
    );
    expect(resolveBoardSort({})).toBeUndefined();
    expect(resolveBoardSort({ orderField: '_order' })).toBe('_order');
    expect(resolveBoardSort({ defaultSort: '-priority', orderField: '_order' })).toBe('-priority');
    expect(
      resolveBoardSort({ orderField: '_order', preferenceSort: '_order_board', viewSlug: 'board' }),
    ).toBe('_order');
    expect(
      resolveBoardSort({
        orderField: '_order',
        querySort: 'priority,-_order_by_stage',
        viewSlug: 'by-stage',
      }),
    ).toBe('priority,-_order');
    expect(
      resolveBoardSort({
        orderField: '_order',
        preferenceSort: '-_order_total,_order_board',
        viewSlug: 'board',
      }),
    ).toBe('-_order_total,_order');
    expect(
      resolveBoardSort({
        orderField: '_order',
        preferenceSort: '_order_boards',
        viewSlug: 'board',
      }),
    ).toBe('_order_boards');
  });

  it('builds per-view merged preference updates', () => {
    expect(getBoardPreferenceKey('posts', 'planning')).toBe('collection-posts-view-planning');
    expect(
      getBoardPreferenceUpdate('posts', 'planning', { groupBy: '-stage', sort: 'priority,-name' }),
    ).toEqual([
      'collection-posts-view-planning',
      { groupBy: '-stage', sort: 'priority,-name' },
      true,
    ]);
    expect(getBoardPreferenceUpdate('posts', 'planning', { sort: '' })).toEqual([
      'collection-posts-view-planning',
      { sort: '' },
      true,
    ]);
    expect(
      getBoardPreferenceUpdate('posts', 'planning', {
        columns: [{ accessor: 'title', active: true }],
      }),
    ).toEqual([
      'collection-posts-view-planning',
      { columns: [{ accessor: 'title', active: true }] },
      true,
    ]);
  });

  it('normalizes the raw URL columns string into column preferences', () => {
    expect(
      resolveBoardColumnPreferences({
        defaultFields: ['title', 'stage'],
        queryColumns: '["title","-stage","workflow.owner"]',
        useAsTitle: 'title',
      }),
    ).toEqual([
      { accessor: 'title', active: true },
      { accessor: 'stage', active: false },
      { accessor: 'workflow.owner', active: true },
    ]);
    expect(
      resolveBoardColumnPreferences({
        queryColumns: ['title', '-stage'],
        useAsTitle: 'title',
      }),
    ).toEqual([
      { accessor: 'title', active: true },
      { accessor: 'stage', active: false },
    ]);
  });

  it('resolves board columns from URL, then the board preference, then board defaultFields', () => {
    const preferenceColumns = [
      { accessor: 'title', active: true },
      { accessor: 'stage', active: false },
    ];

    expect(
      resolveBoardColumnPreferences({
        defaultFields: ['title', 'stage'],
        preferenceColumns,
        queryColumns: '["stage"]',
        useAsTitle: 'title',
      }),
    ).toEqual([{ accessor: 'stage', active: true }]);
    expect(
      resolveBoardColumnPreferences({
        defaultFields: ['title', 'stage'],
        preferenceColumns,
        useAsTitle: 'title',
      }),
    ).toEqual(preferenceColumns);
    expect(
      resolveBoardColumnPreferences({
        defaultFields: ['title', 'stage'],
        useAsTitle: 'title',
      }),
    ).toEqual([
      { accessor: 'title', active: true },
      { accessor: 'stage', active: true },
    ]);
  });

  it('seeds board columns from useAsTitle when the board declares no defaultFields', () => {
    expect(resolveBoardColumnPreferences({ useAsTitle: 'title' })).toEqual([
      { accessor: 'title', active: true },
    ]);
    expect(resolveBoardColumnPreferences({ defaultFields: [] })).toEqual([
      { accessor: 'id', active: true },
    ]);
  });

  it('ignores the list view columns when resolving board columns', () => {
    expect(
      resolveBoardColumnPreferences({
        defaultFields: ['stage'],
        preferenceColumns: undefined,
        queryColumns: undefined,
        useAsTitle: 'title',
      }),
    ).toEqual([{ accessor: 'stage', active: true }]);
  });

  it('renders active columns in order and never duplicates the doc title', () => {
    const columns = [
      { accessor: 'title', active: true },
      { accessor: 'stage', active: true },
      { accessor: 'priority', active: false },
      { accessor: 'workflow.owner', active: true },
    ];

    expect(getBoardCardColumns(columns, 'title')).toEqual([
      { accessor: 'stage', active: true },
      { accessor: 'workflow.owner', active: true },
    ]);
    expect(getBoardCardColumns(columns, 'id')).toEqual([
      { accessor: 'title', active: true },
      { accessor: 'stage', active: true },
      { accessor: 'workflow.owner', active: true },
    ]);
  });

  it('renders the doc title alone when no other column is active', () => {
    expect(
      getBoardCardColumns(
        [
          { accessor: 'title', active: true },
          { accessor: 'stage', active: false },
        ],
        'title',
      ),
    ).toEqual([]);
    expect(getBoardCardColumns(undefined, 'title')).toEqual([]);
    expect(getBoardCardColumns([{ accessor: '', active: true }], 'title')).toEqual([]);
  });

  it('merges shared filters with categorized and uncategorized columns', () => {
    const where = { owner: { equals: '1' } };

    expect(buildGroupWhere(where, 'workflow.stage', 2)).toEqual({
      and: [where, { 'workflow.stage': { equals: 2 } }],
    });
    expect(buildGroupWhere(undefined, 'stage', null)).toEqual({ stage: { exists: false } });
    expect(getGroupKey(2)).not.toBe(getGroupKey('2'));
  });
});

import { enUS } from 'date-fns/locale';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { formatRecordDate } from '../../../../../packages/ui/src/admin/fields/formatRecordDate.js';
import {
  filterBoardColumns,
  getCollapsedKey,
  getGroupKey,
} from '../../../../../packages/ui/src/admin/views/groups/keys.js';
import {
  getGroupLimit,
  layoutGroups,
  toggleCollapsed,
} from '../../../../../packages/ui/src/admin/views/groups/layout.js';
import {
  groupByPath,
  hasFixedGroups,
  resolveGroupBy,
  resolveGroups,
} from '../../../../../packages/ui/src/admin/views/groups/resolve.js';

const stage = {
  name: 'stage',
  type: 'select',
  options: [
    { label: 'Lead', value: 'lead' },
    { label: 'Qualified', value: 'qualified' },
    { label: 'Won', value: 'won' },
  ],
} as never;

const req = { i18n: { t: (key: string) => key } } as never;

describe('fixed board columns', () => {
  const columns = [{ value: 'idea' }, { value: 'ready' }, { value: 'filming' }];

  it('uses the configured range and preserves option order', () => {
    expect(filterBoardColumns(columns, 'stage', { stage: { in: ['ready', 'idea'] } })).toEqual(
      columns.slice(0, 2),
    );
    expect(filterBoardColumns(columns, 'stage', { stage: { equals: 'filming' } })).toEqual(
      columns.slice(2),
    );
    expect(filterBoardColumns(columns, 'stage', { project: { equals: 'studio' } })).toBe(columns);
    expect(filterBoardColumns(columns, 'stage', { stage: { in: [] } })).toEqual([]);
  });
});

describe('list groups', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('groups by the query, then the configured field, and not at all when the query says so', () => {
    const resolve = (query: Record<string, unknown>) =>
      resolveGroupBy({ configuredGroupBy: 'configured', query });

    expect(resolve({ groupBy: '-query' })).toBe('-query');
    expect(resolve({})).toBe('configured');
    expect(resolve({ groupBy: '' })).toBe('');
    expect(resolve({ groupBy: undefined })).toBe('');
    expect(resolveGroupBy({ query: {} })).toBe('');
  });

  it('strips direction only from the selected field path', () => {
    expect(groupByPath('-workflow.stage')).toBe('workflow.stage');
    expect(groupByPath('workflow.stage')).toBe('workflow.stage');
    expect(groupByPath('')).toBeUndefined();
  });

  it('lists select groups in option order and checkbox groups as true then false', async () => {
    const groups = await resolveGroups({
      collectionSlug: 'deals',
      field: stage,
      path: 'stage',
      req,
    });

    expect(groups.map((group) => group.label)).toEqual(['Lead', 'Qualified', 'Won']);

    await expect(
      resolveGroups({
        collectionSlug: 'deals',
        field: { name: 'done', type: 'checkbox' } as never,
        path: 'done',
        req,
      }),
    ).resolves.toEqual([
      { key: 'boolean:true', kind: 'option', label: 'general:true', value: true },
      { key: 'boolean:false', kind: 'option', label: 'general:false', value: false },
    ]);
  });

  it('gives a users column the person for its avatar', async () => {
    const findDistinct = vi.fn().mockResolvedValue({
      values: [{ owner: { email: 'ada@example.com', id: 7, name: 'Ada Lovelace' } }],
    });

    await expect(
      resolveGroups({
        collectionSlug: 'deals',
        field: { name: 'owner', type: 'relationship', relationTo: 'users' } as never,
        path: 'owner',
        req: {
          payload: {
            config: {
              admin: { user: 'users' },
              collections: [{ slug: 'users', admin: { useAsTitle: 'name' }, fields: [] }],
            },
            findDistinct,
          },
        } as never,
      }),
    ).resolves.toEqual([
      {
        key: 'number:7',
        kind: 'user',
        label: 'Ada Lovelace',
        user: { colorSeed: '7', email: 'ada@example.com', id: 7, name: 'Ada Lovelace' },
        value: 7,
      },
    ]);
    expect(findDistinct.mock.calls[0][0].populate).toEqual({ users: { email: true, name: true } });
  });

  it("reads a users column's photo, and asks Gravatar only when admin.avatar says so", async () => {
    const owner = {
      avatarURL: '/api/files/file/ada.jpg',
      email: 'ada@example.com',
      id: 7,
      name: 'Ada Lovelace',
    };

    const findDistinct = vi.fn().mockResolvedValue({ values: [{ owner }] });
    const photo = {
      name: 'photo',
      type: 'upload',
      admin: { custom: { frogbot: { kind: { type: 'avatar' } } } },
    };

    const groups = await resolveGroups({
      collectionSlug: 'deals',
      field: { name: 'owner', type: 'relationship', relationTo: 'users' } as never,
      path: 'owner',
      req: {
        payload: {
          config: {
            admin: { avatar: 'gravatar', user: 'users' },
            collections: [{ slug: 'users', admin: { useAsTitle: 'name' }, fields: [photo] }],
          },
          findDistinct,
        },
      } as never,
    });

    expect(groups[0].user).toEqual({
      colorSeed: '7',
      email: 'ada@example.com',
      gravatar: true,
      id: 7,
      name: 'Ada Lovelace',
      src: '/api/files/file/ada.jpg',
    });
    expect(findDistinct.mock.calls[0][0].populate).toEqual({
      users: { avatarURL: true, email: true, name: true, photo: true },
    });
  });

  it('lists relationship groups from the values present under the view filter', async () => {
    const findDistinct = vi
      .fn()
      .mockResolvedValue({ values: [{ company: { id: 3, name: 'Acme' } }] });

    const where = { name: { like: 'Inbound' } };

    await expect(
      resolveGroups({
        collectionSlug: 'deals',
        field: { name: 'company', type: 'relationship', relationTo: 'companies' } as never,
        path: 'company',
        req: {
          payload: {
            config: {
              admin: { user: 'users' },
              collections: [{ slug: 'companies', admin: { useAsTitle: 'name' } }],
            },
            findDistinct,
          },
        } as never,
        where,
      }),
    ).resolves.toEqual([{ key: 'number:3', kind: 'relation', label: 'Acme', value: 3 }]);
    expect(findDistinct).toHaveBeenCalledWith(
      expect.objectContaining({ overrideAccess: false, where }),
    );
  });

  it('heads day-only date groups with the short date their cells show', async () => {
    vi.useFakeTimers({ now: new Date('2026-06-15T12:00:00Z'), toFake: ['Date'] });

    const findDistinct = vi.fn().mockResolvedValue({
      values: [{ dueDate: '2026-06-06T12:00:00.000Z' }, { dueDate: '2026-06-16T12:00:00.000Z' }],
    });

    const dateReq = {
      headers: new Headers({ cookie: 'frogbot-tz=Pacific%2FAuckland' }),
      i18n: { dateFNS: enUS, language: 'en', t: (key: string) => key },
      payload: {
        config: { admin: { dateFormat: 'MMMM do yyyy, h:mm a' }, collections: [] },
        findDistinct,
      },
    } as never;

    const labels = (date: Record<string, unknown>) =>
      resolveGroups({
        collectionSlug: 'tasks',
        field: { name: 'dueDate', type: 'date', admin: { date } } as never,
        path: 'dueDate',
        req: dateReq,
      }).then((groups) => groups.map((group) => group.label));

    await expect(labels({ pickerAppearance: 'dayOnly' })).resolves.toEqual(['Jun 6', 'Today']);
    await expect(labels({ pickerAppearance: 'default' })).resolves.toEqual(['Jun 7', 'Tomorrow']);
    await expect(labels({})).resolves.toEqual(['Jun 7', 'Tomorrow']);
    await expect(
      labels({ displayFormat: 'MMM d, yyyy', pickerAppearance: 'dayOnly' }),
    ).resolves.toEqual(['Jun 6, 2026', 'Jun 16, 2026']);
  });

  it('heads every date kind with the text its cells show', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-11T15:00:00Z'), toFake: ['Date'] });

    const heading = (field: Record<string, unknown>, value: string, docs?: unknown[]) =>
      resolveGroups({
        collectionSlug: 'tasks',
        field: { name: 'due', type: 'date', ...field } as never,
        path: 'due',
        req: {
          headers: new Headers({ cookie: 'frogbot-tz=America%2FNew_York' }),
          i18n: { dateFNS: enUS, language: 'en', t: (key: string) => key },
          payload: {
            config: { admin: { dateFormat: 'MMMM do yyyy, h:mm a' }, collections: [] },
            find: vi.fn().mockResolvedValue({ docs: docs ?? [{ due: value }] }),
            findDistinct: vi.fn().mockResolvedValue({ values: [{ due: value }] }),
          },
        } as never,
      }).then((groups) => groups.map((group) => group.label));

    const appearance = (pickerAppearance: string) => ({ admin: { date: { pickerAppearance } } });

    await expect(heading(appearance('monthOnly'), '2026-06-01T12:00:00.000Z')).resolves.toEqual([
      'Jun 2026',
    ]);
    await expect(heading(appearance('timeOnly'), '2026-06-01T14:30:00.000Z')).resolves.toEqual([
      '10:30 AM',
    ]);
    await expect(heading(appearance('dayAndTime'), '2026-12-12T14:00:00.000Z')).resolves.toEqual([
      'Tomorrow 9 AM',
    ]);
    await expect(heading({ name: 'createdAt' }, '2026-12-11T14:55:00.000Z')).resolves.toEqual([
      '5m ago',
    ]);

    for (const [pickerAppearance, value] of [
      ['dayOnly', '2026-12-10T23:00:00.000Z'],
      ['default', '2026-06-06T00:00:00.000Z'],
    ]) {
      const field = { ...appearance(pickerAppearance), name: 'due', timezone: true };
      const row = { due: value, due_tz: 'Pacific/Auckland' };
      const cell = formatRecordDate(value, {
        field,
        locale: 'en',
        now: Date.now(),
        row,
        timeZone: 'America/New_York',
      })?.text;

      expect(cell).toBe(pickerAppearance === 'dayOnly' ? 'Yesterday' : 'Jun 6');
      await expect(heading(field, value, [row])).resolves.toEqual([cell]);
    }
  });

  it('treats only options as fixed groups', () => {
    expect(hasFixedGroups(stage)).toBe(true);
    expect(hasFixedGroups({ name: 'done', type: 'checkbox' } as never)).toBe(true);
    expect(hasFixedGroups({ name: 'company', type: 'relationship' } as never)).toBe(false);
  });

  it('lays out every option in order, then stray values, then "No value" last', async () => {
    const groups = await resolveGroups({
      collectionSlug: 'deals',
      field: stage,
      path: 'stage',
      req,
    });

    const layout = layoutGroups({
      descending: false,
      fixed: true,
      groups,
      limit: 2,
      noValueLabel: 'No value',
      page: 1,
      strays: [{ key: getGroupKey('archived'), label: 'archived', value: 'archived' }],
    });

    expect(layout.groups.map(({ keepEmpty, label }) => [label, keepEmpty])).toEqual([
      ['Lead', true],
      ['Qualified', true],
      ['Won', true],
      ['archived', false],
      ['No value', false],
    ]);
    expect(layout.groups.at(-1)).toMatchObject({ key: getGroupKey(null), value: null });
    expect(layout.totalPages).toBe(1);
  });

  it('reverses a descending groupBy and leaves out "No value" when it has no records', async () => {
    const groups = await resolveGroups({
      collectionSlug: 'deals',
      field: stage,
      path: 'stage',
      req,
    });

    expect(
      layoutGroups({
        descending: true,
        fixed: true,
        groups,
        limit: 10,
        page: 1,
      }).groups.map(({ label }) => label),
    ).toEqual(['Won', 'Qualified', 'Lead']);
  });

  it('pages value groups by the list page size, "No value" on the last page', () => {
    const groups = [1, 2, 3].map((id) => ({ key: getGroupKey(id), label: `C${id}`, value: id }));
    const page = (value: number) =>
      layoutGroups({
        descending: false,
        fixed: false,
        groups,
        limit: 2,
        noValueLabel: 'No value',
        page: value,
      });

    expect(page(1).groups.map(({ label }) => label)).toEqual(['C1', 'C2']);
    expect(page(2).groups.map(({ keepEmpty, label }) => [label, keepEmpty])).toEqual([
      ['C3', false],
      ['No value', false],
    ]);
    expect(page(2).totalPages).toBe(2);
  });

  it('toggles collapsed keys, dropping anything malformed', () => {
    expect(toggleCollapsed(['a', 3, 'b'], 'c', true)).toEqual(['a', 'b', 'c']);
    expect(toggleCollapsed(['a', 'c'], 'c', false)).toEqual(['a']);
    expect(toggleCollapsed(['c'], 'c', true)).toEqual(['c']);
    expect(toggleCollapsed(undefined, 'c', true)).toEqual(['c']);
  });

  it("reads a group's row limit from Payload's queryByGroup, as JSON or an object", () => {
    expect(
      getGroupLimit(JSON.stringify({ 'string:lead': { limit: 150 } }), 'string:lead', 50),
    ).toBe(150);
    expect(getGroupLimit({ 'string:lead': { limit: '100' } }, 'string:lead', 50)).toBe(100);
    expect(getGroupLimit({ 'string:lead': { limit: 100 } }, 'string:won', 50)).toBe(50);
    expect(getGroupLimit('{not json', 'string:lead', 50)).toBe(50);
    expect(getGroupLimit({ 'string:lead': { limit: 10 } }, 'string:lead', 50)).toBe(50);
  });

  it('keys a configured collapsed value like the column it names', () => {
    expect(getCollapsedKey({ name: 'flagged', type: 'checkbox' }, 'true')).toBe(getGroupKey(true));
    expect(getCollapsedKey({ name: 'flagged', type: 'checkbox' }, 'false')).toBe(
      getGroupKey(false),
    );
    expect(getCollapsedKey(stage, 'done')).toBe(getGroupKey('done'));
  });
});

import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { GroupSectionProps } from '../../../../../packages/ui/src/admin/views/List/GroupSection.client.js';

type Row = { id: number; project: number };

type FindArgs = { limit: number; locale?: unknown; pagination?: boolean; where?: unknown };

const renderTable = vi.hoisted(() => vi.fn<(props: { data?: { docs: Row[] } }) => unknown>());

vi.mock('@payloadcms/ui/rsc', () => ({ renderTable }));

vi.mock('@payloadcms/ui/shared', () => ({ formatDate: ({ date }: { date: string }) => date }));

vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  canAccessAdmin: () => Promise.resolve(),
}));

vi.mock('@payloadcms/ui/utilities/getClientConfig', () => ({
  getClientConfig: () => ({ collections: [{ slug: 'tasks' }] }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/List/GroupSection.client.js', () => ({
  GroupSection: () => null,
}));

const { renderGroupedTable } =
  await import('../../../../../packages/ui/src/admin/views/List/groupedTable.js');

const { renderListGroupsHandler } =
  await import('../../../../../packages/ui/src/admin/views/List/renderListGroups.js');

const collectionConfig = {
  admin: { pagination: { defaultLimit: 50, limits: [25, 50, 100] }, useAsTitle: 'title' },
  fields: [
    { name: 'title', type: 'text' },
    { name: 'project', relationTo: 'projects', type: 'relationship' },
  ],
  labels: { plural: 'Tasks', singular: 'Task' },
  slug: 'tasks',
  timestamps: true,
};

const makeRows = (projects: number, each: number): Row[] =>
  Array.from({ length: projects * each }, (_, index) => ({
    id: index + 1,
    project: Math.floor(index / each) + 1,
  }));

function matches(row: Row, where: unknown): boolean {
  const { and, project } = (where ?? {}) as {
    and?: unknown[];
    project?: { equals?: number; exists?: boolean };
  };

  return (
    (and ?? []).every((item) => matches(row, item)) &&
    (project?.equals === undefined || project.equals === row.project) &&
    project?.exists !== false
  );
}

function setup(rows: Row[], query: Record<string, unknown> = {}) {
  const find = vi.fn(({ limit, where }: FindArgs) => {
    const found = rows.filter((row) => matches(row, where));

    return Promise.resolve({
      docs: limit ? found.slice(0, limit) : found,
      totalDocs: found.length,
    });
  });

  const projects = [...new Set(rows.map(({ project }) => project))];

  const payload = {
    collections: { tasks: { config: collectionConfig } },
    config: {
      admin: { user: 'users' },
      collections: [{ admin: { useAsTitle: 'name' }, slug: 'projects' }],
      routes: { admin: '/admin' },
    },
    find,
    findByID: vi.fn(({ id }: { id: string }) =>
      Promise.resolve(rows.find((row) => String(row.id) === id) ?? null),
    ),
    findDistinct: () =>
      Promise.resolve({ values: projects.map((id) => ({ project: { id, name: `P${id}` } })) }),
  };

  const req = {
    i18n: { language: 'en', t: (key: string) => key },
    payload,
    query,
    user: { id: 1 },
  };

  const run = (options: { collapsed?: string[]; limit?: number } = {}) =>
    renderGroupedTable({
      access: { hasDeletePermission: true, hasTrashPermission: false },
      canCreate: true,
      clientCollectionConfig: {},
      collapsed: [],
      collectionConfig,
      columns: [{ accessor: 'title', active: true }],
      enableRowSelections: true,
      groupBy: 'project',
      limit: 50,
      preferenceKey: 'k',
      query,
      req,
      ...options,
    } as never);

  return { find, req, run };
}

const sections = (Table: ReactNode[]) =>
  Table.filter((node): node is ReactElement<GroupSectionProps> => isValidElement(node)).map(
    ({ props }) => props,
  );

beforeEach(() => {
  renderTable.mockReset();

  renderTable.mockImplementation(({ data }: { data?: { docs: Row[] } }) => ({
    Table: (
      <table
        {...({ columns: [{ accessor: 'title', active: true }], data: data?.docs ?? [] } as object)}
      />
    ),
  }));
});

const rowsRendered = () =>
  renderTable.mock.calls.reduce((sum, [{ data }]) => sum + (data?.docs.length ?? 0), 0);

describe('a grouped list bigger than one page of rows', () => {
  it('renders one page of rows, and every group with its true count', async () => {
    const { run } = setup(makeRows(40, 60));
    const grouped = (await run())!;
    const groups = sections(grouped.Table);

    expect(rowsRendered()).toBe(50);
    expect(grouped.docs).toHaveLength(50);
    expect(groups.map(({ label }) => label)).toEqual(
      Array.from({ length: 40 }, (_, i) => `P${i + 1}`),
    );
    expect(groups.map(({ count }) => count)).toEqual(Array(40).fill(60));
    expect(groups.filter(({ data }) => data)).toHaveLength(1);
  });

  it('renders the headers of the groups it leaves out, so nothing but their rows is missing', async () => {
    const { run } = setup(makeRows(4, 60));
    const groups = sections((await run())!.Table);

    expect(renderTable).toHaveBeenCalledTimes(4);
    expect(groups.every(({ children }) => isValidElement(children))).toBe(true);
  });

  it('fills the page from several small groups', async () => {
    const { run } = setup(makeRows(20, 20));
    const groups = sections((await run())!.Table);

    expect(groups.filter(({ data }) => data).map(({ label }) => label)).toEqual(['P1', 'P2', 'P3']);
  });

  it('skips collapsed groups when it fills the page', async () => {
    const { run } = setup(makeRows(4, 60));
    const groups = sections((await run({ collapsed: ['number:1'] }))!.Table);

    expect(groups.map(({ collapsed }) => collapsed)).toEqual([true, false, false, false]);
    expect(groups.filter(({ data }) => data).map(({ label }) => label)).toEqual(['P2']);
    expect(groups[0].count).toBe(60);
    expect(groups[0].children).toBeNull();
  });

  it('keeps the rows of a group that "Load more" grew', async () => {
    const { run } = setup(makeRows(4, 120), { queryByGroup: { 'number:3': { limit: 100 } } });
    const groups = sections((await run())!.Table);

    expect(groups.map(({ data }) => data?.docs.length)).toEqual([50, undefined, 100, undefined]);
  });

  it("brings the rows of the linked record's group, so ?record= still scrolls to it", async () => {
    const { run } = setup(makeRows(4, 60), { record: '125' });
    const groups = sections((await run())!.Table);

    expect(groups.filter(({ data }) => data).map(({ label }) => label)).toEqual(['P1', 'P3']);
  });

  it('counts each group once', async () => {
    const { find, run } = setup(makeRows(4, 60));
    const groups = sections((await run())!.Table);

    const counting = find.mock.calls.filter(([{ pagination }]) => pagination !== false);

    expect(counting).toHaveLength(2 + groups.length);
    expect(groups[0].data?.totalDocs).toBe(60);
  });

  it('reads when a record last changed, so the totals follow rows it leaves out', async () => {
    const { find, run } = setup(makeRows(4, 60));

    await run();

    expect(find).toHaveBeenCalledWith(expect.objectContaining({ sort: '-updatedAt' }));
  });
});

describe('the rows of groups asked for later', () => {
  const ask = async (args: { groups?: number; limit?: number; locale?: unknown }) => {
    const { find, req, run } = setup(makeRows(4, 120));
    const { query, Table } = (await run())!;
    const { groupKey, label, value } = sections(Table).find(({ data }) => !data)!;

    const groups = Array.from({ length: args.groups ?? 1 }, (_, index) => ({
      key: index ? `${groupKey}-${index}` : groupKey,
      label,
      value,
    }));

    find.mockClear();

    await renderListGroupsHandler({
      ...query,
      ...args,
      groups,
      req: { ...req, locale: 'de' },
    } as never);

    return find.mock.calls.map(([call]) => call);
  };

  it("reads in the request's locale, though Payload passes the admin's locale object", async () => {
    const calls = await ask({ locale: { code: 'de', label: 'Deutsch' } });

    expect(calls.map(({ locale }) => locale)).toEqual(['de']);
  });

  it.each([
    [25, 25],
    [0, 100],
    [-1, 100],
    [100_000, 100],
  ])('reads a page of the list at most when asked for %i rows', async (limit, read) => {
    const calls = await ask({ limit });

    expect(calls.map((call) => call.limit)).toEqual([read]);
  });

  it('reads no more groups than the largest page of the list has', async () => {
    expect(await ask({ groups: 150 })).toHaveLength(100);
  });
});

describe('a grouped list that fits one page of rows', () => {
  it('renders every row, with no query more than its groups need', async () => {
    const { find, run } = setup(makeRows(5, 10));
    const groups = sections((await run())!.Table);

    expect(rowsRendered()).toBe(50);
    expect(groups.every(({ data }) => data)).toBe(true);
    expect(find).toHaveBeenCalledTimes(2 + groups.length);
  });

  it('renders every group with every row when the list has no page size', async () => {
    const { run } = setup(makeRows(4, 60));
    const groups = sections((await run({ limit: 0 }))!.Table);

    expect(groups.map(({ data }) => data?.docs.length)).toEqual([60, 60, 60, 60]);
  });
});

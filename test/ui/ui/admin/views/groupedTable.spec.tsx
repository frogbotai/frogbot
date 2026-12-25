import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { GroupSectionProps } from '../../../../../packages/ui/src/admin/views/List/GroupSection.client.js';

type Row = { id: number; project: number };

const renderTable = vi.hoisted(() => vi.fn<(props: { data?: { docs: Row[] } }) => unknown>());

vi.mock('@payloadcms/ui/rsc', () => ({ renderTable }));

vi.mock('@payloadcms/ui/shared', () => ({ formatDate: ({ date }: { date: string }) => date }));

vi.mock('../../../../../packages/ui/src/admin/views/List/GroupSection.client.js', () => ({
  GroupSection: () => null,
}));

const { renderGroupedTable } =
  await import('../../../../../packages/ui/src/admin/views/List/groupedTable.js');

const collectionConfig = {
  admin: { useAsTitle: 'title' },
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
  const find = vi.fn(({ limit, where }: { limit: number; where?: unknown }) => {
    const found = rows.filter((row) => matches(row, where));

    return Promise.resolve({
      docs: limit ? found.slice(0, limit) : found,
      totalDocs: found.length,
    });
  });

  const projects = [...new Set(rows.map(({ project }) => project))];

  const payload = {
    collections: { tasks: {} },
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
      req: {
        i18n: { language: 'en', t: (key: string) => key },
        payload,
        query,
        user: { id: 1 },
      },
      ...options,
    } as never);

  return { find, run };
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

  it('reads when a record last changed, so the totals follow rows it leaves out', async () => {
    const { find, run } = setup(makeRows(4, 60));

    await run();

    expect(find).toHaveBeenCalledWith(expect.objectContaining({ sort: '-updatedAt' }));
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

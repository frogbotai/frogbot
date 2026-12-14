import { renderHook } from '@testing-library/react';
import type { ClientField } from 'payload';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ drafts: false }));

const fields = [
  { name: 'title', type: 'text' },
  { name: 'owner', relationTo: 'users', type: 'relationship' },
  { hasMany: true, name: 'tags', relationTo: 'tags', type: 'relationship' },
  { name: 'parent', relationTo: ['tasks', 'projects'], type: 'relationship' },
  { fields: [{ name: 'label', type: 'text' }], name: 'meta', type: 'group' },
] as ClientField[];

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({
    config: { routes: { api: '/api' } },
    getEntityConfig: () => ({
      fields,
      slug: 'tasks',
      versions: mocks.drafts ? { drafts: true } : undefined,
    }),
  }),
}));

const { mergeSavedDoc, useSavedDoc } =
  await import('../../../../../packages/ui/src/admin/views/records/savedDoc.js');

const row: Record<string, unknown> & { id: number } = {
  id: 5,
  meta: { label: 'x' },
  owner: { id: 1, name: 'Sam' },
  parent: { relationTo: 'projects', value: { id: 3, name: 'Launch' } },
  tags: [
    { id: 7, name: 'red' },
    { id: 8, name: 'blue' },
  ],
  title: 'Old',
};

const saved = {
  id: 5,
  meta: { label: 'x' },
  owner: 1,
  parent: { relationTo: 'projects', value: 3 },
  tags: [7, 8],
  title: 'New',
};

const fetchMock = vi.fn();

beforeEach(() => {
  mocks.drafts = false;
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ json: () => Promise.resolve({ fetched: true, id: 5 }), ok: true });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

describe('mergeSavedDoc', () => {
  it("takes the saved fields and keeps the row's populated relationships that still point the same way", () => {
    expect(mergeSavedDoc({ doc: saved, fields, previous: row })).toEqual({
      ...row,
      title: 'New',
    });
  });

  it.each<[string, Record<string, unknown>, Record<string, unknown>?]>([
    ['a single relationship', { owner: 2 }],
    ['a hasMany relationship', { tags: [8, 7] }],
    ['a polymorphic relationship', { parent: { relationTo: 'tasks', value: 3 } }],
    ['a relationship set from empty', { owner: 1 }, { ...row, owner: null }],
    ['a group', { meta: { label: 'y' } }],
  ])('needs a fetch when %s changed', (_, change, previous = row) => {
    expect(mergeSavedDoc({ doc: { ...saved, ...change }, fields, previous })).toBeUndefined();
  });

  it('needs a fetch for a new record that has a relationship', () => {
    expect(mergeSavedDoc({ doc: saved, fields, previous: undefined })).toBeUndefined();
    expect(mergeSavedDoc({ doc: { id: 9, title: 'Plain' }, fields, previous: undefined })).toEqual({
      id: 9,
      title: 'Plain',
    });
  });

  it('treats an empty relationship and an empty list alike', () => {
    expect(
      mergeSavedDoc({ doc: { ...saved, tags: [] }, fields, previous: { ...row, tags: null } }),
    ).toMatchObject({ tags: null, title: 'New' });
  });
});

describe('useSavedDoc', () => {
  it('makes no request when the saved doc is enough', async () => {
    const { result } = renderHook(() => useSavedDoc({ collectionSlug: 'tasks' }));

    await expect(result.current(saved, row)).resolves.toMatchObject({
      owner: row.owner,
      title: 'New',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reads the record once, with the view's populate and the draft, when a relationship changed", async () => {
    mocks.drafts = true;
    const { result } = renderHook(() =>
      useSavedDoc({ collectionSlug: 'tasks', populate: { users: { name: true } } }),
    );

    await expect(result.current({ ...saved, owner: 2 }, row)).resolves.toEqual({
      fetched: true,
      id: 5,
    });

    const url = String((fetchMock.mock.calls[0] as unknown[])[0]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(url).toMatch(/^\/api\/tasks\/5\?/);
    expect(url).toMatch(/[?&]depth=1/);
    expect(url).toMatch(/[?&]draft=true/);
    expect(decodeURIComponent(url)).toMatch(/populate\[users\]\[name\]=true/);
  });

  it('falls back to the saved doc when that read fails', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useSavedDoc({ collectionSlug: 'tasks' }));

    await expect(result.current({ ...saved, owner: 2 }, row)).resolves.toMatchObject({
      owner: 2,
    });
  });
});

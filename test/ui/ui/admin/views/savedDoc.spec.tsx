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
      complete: true,
      row: { ...row, title: 'New' },
    });
  });

  it.each<[string, Record<string, unknown>, Record<string, unknown>?]>([
    ['a single relationship', { owner: 2 }],
    ['a hasMany relationship', { tags: [8, 7] }],
    ['a polymorphic relationship', { parent: { relationTo: 'tasks', value: 3 } }],
    ['a relationship set from empty', { owner: 1 }, { ...row, owner: null }],
    ['a group', { meta: { label: 'y' } }],
  ])('takes the saved value and needs a read when %s changed', (_, change, previous = row) => {
    const merged = mergeSavedDoc({ doc: { ...saved, ...change }, fields, previous });

    expect(merged.complete).toBe(false);
    expect(merged.row).toMatchObject({ ...change, title: 'New' });
  });

  it('needs a read for a new record that has a relationship', () => {
    expect(mergeSavedDoc({ doc: saved, fields, previous: undefined })).toEqual({
      complete: false,
      row: saved,
    });
    expect(mergeSavedDoc({ doc: { id: 9, title: 'Plain' }, fields, previous: undefined })).toEqual({
      complete: true,
      row: { id: 9, title: 'Plain' },
    });
  });

  it('treats an empty relationship and an empty list alike', () => {
    expect(
      mergeSavedDoc({ doc: { ...saved, tags: [] }, fields, previous: { ...row, tags: null } }).row,
    ).toMatchObject({ tags: null, title: 'New' });
  });

  it("keeps the row's join when the saved doc leaves it out, as SQL writes do", () => {
    const tasks = { docs: [{ id: 40, title: 'Write copy' }], hasNextPage: false };
    const withJoin = [
      ...fields,
      { collection: 'tasks', name: 'tasks', on: 'project', type: 'join' },
    ] as ClientField[];

    expect(mergeSavedDoc({ doc: saved, fields: withJoin, previous: { ...row, tasks } })).toEqual({
      complete: true,
      row: { ...row, tasks, title: 'New' },
    });
  });
});

describe('mergeSavedDoc with a select', () => {
  const select = { meta: { label: true }, owner: true, title: true } as const;
  const previous = { id: 5, meta: { label: 'x' }, owner: row.owner, title: 'Old' };

  it('needs no read for relationships and nested fields the row never held', () => {
    const doc = { ...saved, meta: { label: 'x', notes: 'long' } };

    expect(mergeSavedDoc({ doc, fields, previous, select })).toMatchObject({
      complete: true,
      row: { owner: row.owner, title: 'New' },
    });
    expect(mergeSavedDoc({ doc, fields, previous }).complete).toBe(false);
  });

  it.each([
    ['relationship', { owner: 2 }],
    ['nested field', { meta: { label: 'y' } }],
  ])('still reads when a selected %s changed', (_, change) => {
    expect(mergeSavedDoc({ doc: { ...saved, ...change }, fields, previous, select }).complete).toBe(
      false,
    );
  });

  it('sends the select with the read', async () => {
    const { result } = renderHook(() => useSavedDoc({ collectionSlug: 'tasks', select }));

    await result.current({ ...saved, owner: 2 }, previous, vi.fn());

    const url = new URL(String(fetchMock.mock.calls[0][0]), 'http://localhost');

    expect(url.searchParams.get('select[owner]')).toBe('true');
    expect(url.searchParams.get('select[meta][label]')).toBe('true');
  });
});

describe('useSavedDoc', () => {
  it('applies the merged row and makes no request when the saved doc is enough', async () => {
    const apply = vi.fn();
    const { result } = renderHook(() => useSavedDoc({ collectionSlug: 'tasks' }));

    await result.current(saved, row, apply);

    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith(expect.objectContaining({ owner: row.owner, title: 'New' }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("applies the saved doc at once, then the record read once with the view's populate and the draft", async () => {
    mocks.drafts = true;
    const apply = vi.fn();
    const { result } = renderHook(() =>
      useSavedDoc({ collectionSlug: 'tasks', populate: { users: { name: true } } }),
    );

    const done = result.current({ ...saved, owner: 2 }, row, apply);

    expect(apply).toHaveBeenCalledWith(expect.objectContaining({ owner: 2, title: 'New' }));

    await done;

    expect(apply).toHaveBeenLastCalledWith({ fetched: true, id: 5 });

    const url = String((fetchMock.mock.calls[0] as unknown[])[0]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(url).toMatch(/^\/api\/tasks\/5\?/);
    expect(url).toMatch(/[?&]depth=1/);
    expect(url).toMatch(/[?&]draft=true/);
    expect(decodeURIComponent(url)).toMatch(/populate\[users\]\[name\]=true/);
  });

  it('keeps the saved doc when that read fails', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    const apply = vi.fn();
    const { result } = renderHook(() => useSavedDoc({ collectionSlug: 'tasks' }));

    await result.current({ ...saved, owner: 2 }, row, apply);

    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith(expect.objectContaining({ owner: 2 }));
  });

  it("drops an older save's read that lands after a newer save", async () => {
    let resolveRead: (value: unknown) => void = () => undefined;

    fetchMock.mockReturnValueOnce(new Promise((resolve) => (resolveRead = resolve)));

    const shown: Record<string, unknown>[] = [];
    const apply = (doc: Record<string, unknown>) => shown.push(doc);
    const { result } = renderHook(() => useSavedDoc({ collectionSlug: 'tasks' }));

    const first = result.current({ ...saved, owner: 2, title: 'First' }, row, apply);

    await result.current({ ...saved, title: 'Second' }, row, apply);

    resolveRead({
      json: () => Promise.resolve({ ...row, owner: { id: 2, name: 'Kim' }, title: 'First' }),
      ok: true,
    });

    await first;

    expect(shown.at(-1)?.title).toBe('Second');
  });
});

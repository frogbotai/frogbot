import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getPreferences: vi.fn(),
  upsertPreferences: vi.fn(),
}));

vi.mock('@payloadcms/ui/utilities/upsertPreferences', () => mocks);

const { clearStoredLimit, isFreshQuery, mergeViewSetup, pickViewSetup, resolveViewSetup } =
  await import('../../../../../packages/ui/src/admin/views/viewSetup.js');

const { configBase } = await import('../../../../../packages/ui/src/admin/views/viewBase.js');

const count = vi.fn();
const req = { payload: { count }, user: { collection: 'users', id: 'u1' } } as never;
const queryError = (paths: string[] = []) =>
  Object.assign(new Error('The following path cannot be queried'), {
    data: paths.map((path) => ({ path })),
    name: 'QueryError',
  });

describe('view setups', () => {
  beforeEach(() => {
    mocks.getPreferences.mockReset();
    mocks.upsertPreferences.mockReset();
    count.mockReset();
    count.mockResolvedValue({ totalDocs: 1 });
  });

  it('treats a URL with no columns, group, page size, sort or filters as fresh', () => {
    expect(isFreshQuery({})).toBe(true);
    expect(isFreshQuery({ date: '2026-06-15', page: '2', search: 'acme' })).toBe(true);
    expect(isFreshQuery({ groupBy: '' })).toBe(false);
    expect(isFreshQuery({ where: { title: { equals: 'x' } } })).toBe(false);
  });

  it('picks only the setup keys', () => {
    expect(
      pickViewSetup({
        collapsed: ['a'],
        columns: ['title'],
        date: 'x',
        limit: '25',
        sort: '-title',
      }),
    ).toEqual({ columns: ['title'], limit: '25', sort: '-title' });
  });

  it('keeps what the URL leaves out, but drops filters the URL no longer has', () => {
    const existing = {
      collapsed: ['done'],
      columns: ['title'],
      sort: 'title',
      where: { status: { equals: 'open' } },
    };

    expect(mergeViewSetup(existing, { sort: '-title' })).toEqual({
      collapsed: ['done'],
      columns: ['title'],
      sort: '-title',
    });
    expect(mergeViewSetup(existing, { where: { status: { equals: 'won' } } })).toMatchObject({
      sort: 'title',
      where: { status: { equals: 'won' } },
    });
  });

  it('opens the saved setup on a fresh URL without saving anything', async () => {
    mocks.getPreferences.mockResolvedValue({
      id: 1,
      value: { collapsed: ['x'], sort: '-title', where: { a: { equals: 1 } } },
    });

    const setup = await resolveViewSetup({
      collectionSlug: 'tasks',
      query: { date: '2026-06-15' },
      req,
      viewSlug: 'board',
    });

    expect(mocks.getPreferences).toHaveBeenCalledWith(
      'collection-tasks-view-board',
      { count },
      'u1',
      'users',
    );
    expect(mocks.upsertPreferences).not.toHaveBeenCalled();
    expect(setup).toMatchObject({
      fresh: true,
      preferenceKey: 'collection-tasks-view-board',
      query: { date: '2026-06-15', sort: '-title', where: { a: { equals: 1 } } },
    });
  });

  it('uses the target tab layout while replacing or clearing a previous filter', async () => {
    const layout = { sort: '-title', groupBy: 'stage', columns: '["title"]' };
    const where = { priority: { equals: 'high' } };

    mocks.upsertPreferences.mockImplementation(({ customMerge }) =>
      Promise.resolve(customMerge({ ...layout, where: { old: { equals: 'A' } } })),
    );

    for (const filters of [{ where, search: 'blue' }, {}]) {
      const query = { viewFilters: '1', ...filters };
      const result = await resolveViewSetup({
        collectionSlug: 'tasks',
        query,
        req,
        viewSlug: 'studio-list',
      });

      expect(result.query).toEqual({ ...layout, ...query });
      expect(result.saved.where).toEqual(filters.where);
    }
  });

  it("saves the URL's setup and renders the URL as it is", async () => {
    mocks.upsertPreferences.mockImplementation(({ customMerge, value }) =>
      Promise.resolve(customMerge({ where: { old: { equals: 1 } }, collapsed: [] }, value)),
    );

    const setup = await resolveViewSetup({
      collectionSlug: 'tasks',
      query: { columns: '["title"]', page: '1' },
      req,
      viewSlug: 'list',
    });

    expect(mocks.upsertPreferences).toHaveBeenCalledWith(
      expect.objectContaining({
        key: 'collection-tasks-view-list',
        value: { columns: '["title"]' },
      }),
    );
    expect(setup.preference).toEqual({ collapsed: [], columns: '["title"]' });
    expect(setup.query).toEqual({ columns: '["title"]', page: '1' });
  });

  it('ignores a saved value that is not an object', () => {
    expect(mergeViewSetup('abc' as never, { sort: 'title' })).toEqual({ sort: 'title' });
    expect(mergeViewSetup(['a'] as never, { sort: 'title' })).toEqual({ sort: 'title' });
  });

  it('does not save filters the database refuses', async () => {
    count.mockRejectedValue(queryError());
    mocks.getPreferences.mockResolvedValue({ id: 1, value: { sort: 'title' } });

    const where = { nonexistentField: { equals: 'x' } };
    const setup = await resolveViewSetup({
      collectionSlug: 'tasks',
      query: { where },
      req,
      viewSlug: 'board',
    });

    expect(count).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'tasks', overrideAccess: false, where }),
    );
    expect(mocks.upsertPreferences).not.toHaveBeenCalled();
    expect(setup.preference).toEqual({ sort: 'title' });
  });

  it('drops saved filters the database now refuses, so the plain view opens', async () => {
    count.mockRejectedValue(queryError());

    mocks.getPreferences.mockResolvedValue({
      id: 1,
      value: { sort: 'title', where: { renamed: { equals: 'x' } } },
    });

    mocks.upsertPreferences.mockImplementation(({ customMerge, value }) =>
      Promise.resolve(customMerge({ sort: 'title', where: { renamed: { equals: 'x' } } }, value)),
    );

    const setup = await resolveViewSetup({
      collectionSlug: 'tasks',
      query: {},
      req,
      viewSlug: 'board',
    });

    expect(setup.query).toEqual({ sort: 'title' });
    expect(setup.preference).toEqual({ sort: 'title' });
  });

  it('reports a refused saved filter but leaves it stored when the caller clears it later', async () => {
    count.mockRejectedValue(queryError());

    mocks.getPreferences.mockResolvedValue({
      id: 1,
      value: { sort: 'title', where: { renamed: { equals: 'x' } } },
    });

    const setup = await resolveViewSetup({
      clearRefused: false,
      collectionSlug: 'tasks',
      query: {},
      req,
      viewSlug: 'list',
    });

    expect(mocks.upsertPreferences).not.toHaveBeenCalled();
    expect(setup.refusedWhere).toEqual(['renamed']);
    expect(setup.query).toEqual({ sort: 'title' });
  });

  it('names only the fields Payload refused', async () => {
    count.mockRejectedValue(queryError(['owner']));

    mocks.getPreferences.mockResolvedValue({
      id: 1,
      value: {
        where: { or: [{ and: [{ status: { equals: 'done' } }, { owner: { equals: 'x' } }] }] },
      },
    });

    const setup = await resolveViewSetup({
      clearRefused: false,
      collectionSlug: 'tasks',
      query: {},
      req,
      viewSlug: 'list',
    });

    expect(setup.refusedWhere).toEqual(['owner']);
  });

  it('checks a stored filter again on a redirect that announces it, and keeps one that works', async () => {
    const where = { title: { like: 'a' } };

    mocks.getPreferences.mockResolvedValue({ id: 1, value: { sort: 'title', where } });

    mocks.upsertPreferences.mockImplementation(({ customMerge, value }) =>
      Promise.resolve(customMerge({ sort: 'title', where }, value)),
    );

    const setup = await resolveViewSetup({
      checkStoredWhere: true,
      clearRefused: false,
      collectionSlug: 'tasks',
      query: { sort: 'title', where },
      req,
      viewSlug: 'list',
    });

    expect(setup.refusedWhere).toBeUndefined();
    expect(setup.preference).toEqual({ sort: 'title', where });
  });

  it('keeps a refused stored filter through the announcing redirect, so a repeat render still names it', async () => {
    const where = { renamed: { equals: 'x' } };

    count.mockRejectedValue(queryError(['renamed']));
    mocks.getPreferences.mockResolvedValue({ id: 1, value: { sort: 'title', where } });

    mocks.upsertPreferences.mockImplementation(({ customMerge, value }) =>
      Promise.resolve(customMerge({ sort: 'title', where }, value)),
    );

    const setup = await resolveViewSetup({
      checkStoredWhere: true,
      clearRefused: false,
      collectionSlug: 'tasks',
      query: { sort: 'title' },
      req,
      viewSlug: 'list',
    });

    expect(setup.refusedWhere).toEqual(['renamed']);
    expect(setup.preference).toEqual({ sort: 'title', where });
    expect(setup.query).toEqual({ sort: 'title' });
  });

  it('still fails on errors other than a refused query', async () => {
    count.mockRejectedValue(new Error('database down'));

    await expect(
      resolveViewSetup({
        collectionSlug: 'tasks',
        query: { where: { title: { equals: 'x' } } },
        req,
        viewSlug: 'board',
      }),
    ).rejects.toThrow('database down');
  });

  describe('page size at the view default', () => {
    it('does not save a URL limit equal to the default, and drops one already saved', async () => {
      mocks.upsertPreferences.mockImplementation(({ customMerge, value }) =>
        Promise.resolve(customMerge({ limit: '25', sort: 'title' }, value)),
      );

      const setup = await resolveViewSetup({
        collectionSlug: 'logs',
        defaultLimit: 50,
        query: { limit: '50', page: '1' },
        req,
        viewSlug: 'list',
      });

      expect(mocks.upsertPreferences).toHaveBeenCalledWith(expect.objectContaining({ value: {} }));
      expect(setup.preference).toEqual({ sort: 'title' });
      expect(setup.query).toEqual({ limit: '50', page: '1' });
    });

    it('saves a URL limit that differs from the default', async () => {
      mocks.upsertPreferences.mockImplementation(({ customMerge, value }) =>
        Promise.resolve(customMerge({ sort: 'title' }, value)),
      );

      const setup = await resolveViewSetup({
        collectionSlug: 'logs',
        defaultLimit: 50,
        query: { limit: '25' },
        req,
        viewSlug: 'list',
      });

      expect(setup.preference).toEqual({ limit: '25', sort: 'title' });
      expect(setup.saved).toEqual({ limit: '25', sort: 'title' });
    });

    it('never replays a saved limit equal to the default on a fresh visit', async () => {
      mocks.getPreferences.mockResolvedValue({ id: 1, value: { limit: 50, sort: 'title' } });

      const setup = await resolveViewSetup({
        collectionSlug: 'logs',
        defaultLimit: 50,
        query: {},
        req,
        viewSlug: 'list',
      });

      expect(setup.saved).toEqual({ sort: 'title' });
      expect(setup.query).toEqual({ sort: 'title' });
    });

    it('keeps a saved limit when no default is given', async () => {
      mocks.getPreferences.mockResolvedValue({ id: 1, value: { limit: '10' } });

      const setup = await resolveViewSetup({
        collectionSlug: 'tasks',
        query: {},
        req,
        viewSlug: 'gallery',
      });

      expect(setup.saved).toEqual({ limit: '10' });
    });

    it("removes the limit from Payload's list preference with a fresh read, keeping the rest", async () => {
      const find = vi.fn().mockResolvedValue({
        docs: [{ id: 7, value: { limit: 50, sort: '-createdAt' } }],
      });

      const update = vi.fn();
      const listReq = { payload: { find, update }, user: { collection: 'users', id: 'u1' } };

      await clearStoredLimit(listReq as never, 'collection-logs');

      expect(mocks.getPreferences).not.toHaveBeenCalled();
      expect(update).toHaveBeenCalledWith(
        expect.objectContaining({
          collection: 'payload-preferences',
          data: { value: { sort: '-createdAt' } },
          id: 7,
        }),
      );

      update.mockReset();
      find.mockResolvedValue({ docs: [{ id: 7, value: { sort: '-createdAt' } }] });
      await clearStoredLimit(listReq as never, 'collection-logs');

      expect(update).not.toHaveBeenCalled();
    });
  });

  describe('config fingerprints', () => {
    const config = { columns: ['title', 'status'], groupBy: 'status', sort: 'title' };
    const base = configBase(config);

    it('opens without a stored key whose config changed, keeping the others', async () => {
      mocks.getPreferences.mockResolvedValue({
        id: 1,
        value: {
          base: { columns: 'stale', sort: base.sort },
          columns: '["title"]',
          sort: '-dueDate',
        },
      });

      const setup = await resolveViewSetup({
        collectionSlug: 'tasks',
        config,
        query: {},
        req,
        viewSlug: 'list',
      });

      expect(setup.saved).toEqual({ sort: '-dueDate' });
      expect(setup.dropped).toEqual(['columns']);
      expect(setup.adjusted).toBe(true);
      expect(setup.base).toEqual(base);
    });

    it('saves URL keys with the config fingerprint, also on a first save', async () => {
      mocks.upsertPreferences.mockImplementation(({ customMerge, value }) =>
        Promise.resolve(
          customMerge(
            { base: { columns: 'stale' }, columns: '["title"]', widths: { a: 1 } },
            value,
          ),
        ),
      );

      const setup = await resolveViewSetup({
        collectionSlug: 'tasks',
        config,
        query: { groupBy: 'status', sort: '-title' },
        req,
        viewSlug: 'list',
      });

      expect(mocks.upsertPreferences).toHaveBeenCalledWith(
        expect.objectContaining({
          value: {
            base: { groupBy: base.groupBy, sort: base.sort },
            groupBy: 'status',
            sort: '-title',
          },
        }),
      );
      expect(setup.preference).toEqual({
        base: { groupBy: base.groupBy, sort: base.sort },
        groupBy: 'status',
        sort: '-title',
        widths: { a: 1 },
      });
    });

    it('says nothing is adjusted when the stored grouping is the configured one', async () => {
      mocks.getPreferences.mockResolvedValue({ id: 1, value: { groupBy: 'status' } });

      const setup = await resolveViewSetup({
        collectionSlug: 'tasks',
        config,
        query: {},
        req,
        viewSlug: 'list',
      });

      expect(setup.adjusted).toBe(false);
      expect(setup.dropped).toBeUndefined();
    });

    it('reports a stale key dropped on a visit with a query string', async () => {
      const existing = { base: { sort: configBase({ sort: '-dueDate' }).sort }, sort: '-dueDate' };

      mocks.upsertPreferences.mockImplementation(({ customMerge, value }) =>
        Promise.resolve(customMerge(existing, value)),
      );

      const setup = await resolveViewSetup({
        clearRefused: false,
        collectionSlug: 'tasks',
        config: { columns: ['title', 'estimate'], groupBy: 'project', sort: 'title' },
        query: { where: { title: { like: 'x' } } },
        req,
        viewSlug: 'list',
      });

      expect(setup.preference).not.toHaveProperty('sort');
      expect(setup.dropped).toEqual(['sort']);
    });
  });
});

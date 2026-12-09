import { type ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  preference: undefined as undefined | { date?: string; mode?: string },
  query: {} as Record<string, unknown>,
}));

vi.mock('@payloadcms/ui/rsc', () => ({
  getColumns: () => [],
  renderTable: () => ({ columnState: [] }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/collectionViews.js', () => ({
  getActiveViewSlug: () => 'timeline',
  resolveCollectionViews: () =>
    Promise.resolve({
      runtime: [{ end: 'due', slug: 'timeline', start: 'start', type: 'timeline' }],
      views: [{ slug: 'timeline', type: 'timeline' }],
    }),
  withPageProps: () =>
    Promise.resolve({
      clientConfig: { collections: [] },
      collectionConfig: {
        admin: { useAsTitle: 'title' },
        fields: [],
        flattenedFields: [
          { name: 'start', type: 'date' },
          { name: 'due', type: 'date' },
        ],
      },
      collectionSlug: 'tasks',
      importMap: {},
      initPageResult: {
        permissions: { collections: {} },
        req: {
          i18n: { language: 'en', t: (key: string) => key },
          payload: { config: { admin: {} }, find: mocks.find },
          query: mocks.query,
          user: { id: 1 },
        },
      },
      payload: {},
      server: { notFound: () => null },
    }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/viewSetup.js', async (original) => ({
  ...(await original<object>()),
  resolveViewSetup: () =>
    Promise.resolve({ preference: mocks.preference, preferenceKey: 'k', query: mocks.query }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/CollectionViewShell.js', () => ({
  CollectionViewShell: () => null,
}));

vi.mock('../../../../../packages/ui/src/admin/views/Calendar/CalendarPreference.client.js', () => ({
  CalendarPreference: () => null,
}));

vi.mock('../../../../../packages/ui/src/admin/views/Timeline/TimelineView.client.js', () => ({
  TimelineViewClient: () => null,
}));

const { TimelineView } =
  await import('../../../../../packages/ui/src/admin/views/Timeline/index.js');

type Rendered = ReactElement<{
  children: [ReactElement<{ mode?: string }>, ReactElement<{ date: string; mode: string }>];
}>;

const render = async () => (await TimelineView({} as never)) as Rendered;
const queryError = () =>
  Object.assign(new Error('The following path cannot be queried: due'), { name: 'QueryError' });

const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

beforeEach(() => {
  mocks.find.mockReset();
  mocks.preference = undefined;

  for (const key of Object.keys(mocks.query)) delete mocks.query[key];
});

describe('timeline view fit on open', () => {
  it('opens at week before today when the fit query is rejected', async () => {
    mocks.find.mockRejectedValue(queryError());

    const [, client] = (await render()).props.children;

    expect(client.props.mode).toBe('week');
    expect(client.props.date).toBe(day(-9));
  });

  it('still fails on errors other than a rejected query', async () => {
    mocks.find.mockRejectedValue(new Error('database down'));

    await expect(render()).rejects.toThrow('database down');
  });

  it("doesn't save the fitted mode for an unknown ?mode=", async () => {
    mocks.find.mockResolvedValue({
      docs: [{ due: `${day(80)}T12:00:00.000Z`, id: 1, start: `${day(0)}T12:00:00.000Z` }],
    });

    mocks.query.mode = 'foo';

    const [preference, client] = (await render()).props.children;

    expect(client.props.mode).toBe('month');
    expect(preference.props.mode).toBeUndefined();
  });

  it('saves a known ?mode=', async () => {
    mocks.find.mockResolvedValue({ docs: [] });
    mocks.query.mode = 'month';

    const [preference] = (await render()).props.children;

    expect(preference.props.mode).toBe('month');
  });
});

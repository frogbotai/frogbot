import { describe, expect, it, vi } from 'vitest';

import {
  findActiveView,
  getActiveViewSlug,
  resolveCollectionViews,
} from '../../../../../packages/ui/src/admin/views/collectionViews.js';

describe('collection view resolution', () => {
  it('evaluates access on the server and removes denied metadata', async () => {
    const allowed = vi.fn(() => true);
    const denied = vi.fn(() => false);
    const req = { frogbot: {}, user: { id: '1' } };
    const result = await resolveCollectionViews({
      collectionConfig: {
        admin: {
          custom: {
            frogbot: {
              views: [
                { label: 'Open', path: '', slug: 'open', type: 'board' },
                { label: 'Secret', path: '/secret', slug: 'secret', type: 'board' },
              ],
            },
          },
        },
        custom: {
          frogbot: {
            collectionViews: [
              { access: allowed, slug: 'open', type: 'board' },
              { access: denied, slug: 'secret', type: 'board' },
            ],
          },
        },
      },
      initPageResult: { req },
    } as never);

    expect(result.views.map(({ slug }) => slug)).toEqual(['open']);
    expect(allowed).toHaveBeenCalledWith({ req });
    expect(denied).toHaveBeenCalledWith({ req });
  });

  it('evaluates access against a request passed without initPageResult', async () => {
    const access = vi.fn(() => false);
    const req = { frogbot: {}, user: { id: '1' } };
    const result = await resolveCollectionViews({
      collectionConfig: {
        admin: {
          custom: { frogbot: { views: [{ label: 'B', path: '', slug: 'b', type: 'board' }] } },
        },
        custom: { frogbot: { collectionViews: [{ access, slug: 'b', type: 'board' }] } },
      },
      req,
    } as never);

    expect(result.views).toEqual([]);
    expect(access).toHaveBeenCalledWith({ req });
  });

  it('resolves root and named routes independently', () => {
    expect(getActiveViewSlug({ viewType: 'list' } as never)).toBeUndefined();
    expect(getActiveViewSlug({ viewType: 'by-stage' } as never)).toBe('by-stage');

    const collectionConfig = { custom: { frogbot: { collectionViews: [{ slug: 'board' }] } } };

    expect(
      getActiveViewSlug({
        collectionConfig,
        params: { segments: ['collections', 'pipelines', 'board'] },
      } as never),
    ).toBe('board');
    expect(
      getActiveViewSlug({
        collectionConfig,
        params: { segments: ['collections', 'pipelines'] },
      } as never),
    ).toBeUndefined();
  });
});

describe('findActiveView', () => {
  const props = (viewType?: string) => {
    const views = [
      { slug: 'stages', type: 'board' },
      { slug: 'schedule', type: 'calendar' },
      { access: () => false, slug: 'secret', type: 'calendar' },
    ];

    return {
      collectionConfig: {
        admin: { custom: { frogbot: { views } } },
        custom: { frogbot: { collectionViews: views } },
      },
      initPageResult: { req: { frogbot: {} } },
      viewType,
    } as never;
  };

  it('finds the view the address names, with every view the person may open', async () => {
    const active = await findActiveView(props('schedule'), 'calendar');

    expect(active?.view.slug).toBe('schedule');
    expect(active?.views.map(({ slug }) => slug)).toEqual(['stages', 'schedule']);
  });

  it('finds the first view when the address names none', async () => {
    expect((await findActiveView(props('list'), 'board'))?.view.slug).toBe('stages');
  });

  it('finds nothing for a view of another type or one the person may not open', async () => {
    expect(await findActiveView(props('schedule'), 'board')).toBeUndefined();
    expect(await findActiveView(props('secret'), 'calendar')).toBeUndefined();
    expect(await findActiveView(props('missing'), 'calendar')).toBeUndefined();
  });
});

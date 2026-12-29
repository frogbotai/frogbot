import { useListQuery } from '@payloadcms/ui/providers/ListQuery';
import {
  RouterAdapterContext,
  type RouterAdapterContextValue,
} from '@payloadcms/ui/providers/RouterAdapter';
import { act, render } from '@testing-library/react';
import * as qs from 'qs-esm';
import { expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ refineListData: vi.fn() }));

vi.mock('@payloadcms/ui', async () => ({
  ...(await vi.importActual('@payloadcms/ui/providers/ListQuery')),
  usePreferences: () => ({}),
}));

vi.mock('../../../../../packages/ui/src/admin/views/collectionViews.js', () => ({
  getActiveViewSlug: () => 'gallery',
  getRuntimeViews: () => [],
}));

vi.mock('../../../../../packages/ui/src/admin/views/frame.js', () => ({
  buildFrameSlots: () => ({}),
}));

vi.mock('../../../../../packages/ui/src/admin/views/CollectionViewFrame.client.js', () => ({
  CollectionViewFrame: () => {
    mocks.refineListData = useListQuery().refineListData as typeof mocks.refineListData;

    return null;
  },
}));

const { CollectionViewShell } =
  await import('../../../../../packages/ui/src/admin/views/CollectionViewShell.js');

async function page(search: string) {
  const shell = await CollectionViewShell({
    children: null,
    clientConfig: { routes: { admin: '/admin' } },
    collectionConfig: { slug: 'projects' },
    collectionSlug: 'projects',
    importMap: {},
    initPageResult: {
      permissions: {},
      req: {
        i18n: {},
        payload: { config: { collections: [] } },
        query: qs.parse(search, { depth: 10, ignoreQueryPrefix: true }),
      },
    },
    server: {},
    totalDocs: 1,
    view: { slug: 'gallery', type: 'gallery' },
    views: [],
  } as never);

  const router = {
    replace: (next: string) => window.history.replaceState(null, '', next),
    replaceState: (next: string) => window.history.replaceState(null, '', next),
  };

  return (
    <RouterAdapterContext
      value={
        {
          router,
          searchParams: new URLSearchParams(search),
        } as unknown as RouterAdapterContextValue
      }
    >
      {shell}
    </RouterAdapterContext>
  );
}

it('keeps the rest of the address as it was when a field is switched, again and again', async () => {
  window.history.replaceState(null, '', '?where[budget][exists]=true');
  const { rerender } = render(await page(window.location.search));

  for (const columns of [['name'], ['-name'], ['name'], ['-name'], ['name']]) {
    await act(() => mocks.refineListData({ columns }) as Promise<void>);
    rerender(await page(window.location.search));
    rerender(await page(window.location.search));

    expect(qs.parse(window.location.search, { ignoreQueryPrefix: true })).toEqual({
      columns: JSON.stringify(columns),
      queryByGroup: '{}',
      where: { budget: { exists: 'true' } },
    });
  }
});

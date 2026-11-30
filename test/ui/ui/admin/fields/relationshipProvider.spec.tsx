import { act, render } from '@testing-library/react';
import type { ClientField } from 'payload';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RelationshipCell } from '../../../../../packages/ui/src/admin/fields/RelationshipCell/index.client';
import {
  RelationshipProvider,
  relationshipReducer,
} from '../../../../../packages/ui/src/admin/fields/RelationshipCell/provider.client';

vi.mock('@payloadcms/ui', async (importOriginal) => {
  const { Fragment, createElement } = await import('react');

  return {
    ...(await importOriginal<object>()),
    Link: ({ children, href }: { children: ReactNode; href: string }) =>
      createElement('a', { href }, children),
    RelationshipProvider: ({ children }: { children: ReactNode }) =>
      createElement(Fragment, null, children),
    useConfig: () => ({
      config: {
        admin: { dateFormat: 'MMMM do yyyy' },
        collections: [{ admin: { useAsTitle: 'name' }, slug: 'boards' }],
        routes: { admin: '/admin', api: '/api' },
      },
      getEntityConfig: ({ collectionSlug }: { collectionSlug: string }) => ({
        admin: { useAsTitle: 'name' },
        slug: collectionSlug,
      }),
    }),
    useDebounce: <T,>(value: T) => value,
    useIntersect: () => [() => undefined, { boundingClientRect: { top: 0 } }],
    useListRelationships: () => ({ documents: {}, getRelationships: () => undefined }),
    useLocale: () => ({ code: 'en' }),
    useTranslation: () => ({ i18n: { language: 'en' }, t: (key: string) => key }),
  };
});

vi.mock('@payloadcms/ui/shared', () => ({
  formatDocTitle: ({ data }: { data: { name?: string } }) => data.name ?? '',
}));

const board = {
  name: 'board',
  type: 'relationship',
  label: 'Board',
  relationTo: 'boards',
} as unknown as ClientField;

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('relationshipReducer', () => {
  it('matches numeric doc IDs against the requested string IDs', () => {
    const state = relationshipReducer(
      {},
      {
        docs: [1, 2, 3].map((value) => ({ relationTo: 'boards', value })),
        type: 'REQUEST',
      },
    );

    expect(
      relationshipReducer(state, {
        docs: [
          { id: 1, name: 'Kitchens' },
          { id: 3, name: 'Gardens' },
        ],
        idsToLoad: ['1', '2', '3'],
        relationTo: 'boards',
        type: 'ADD_LOADED',
      }).boards,
    ).toEqual({ 1: { id: 1, name: 'Kitchens' }, 2: false, 3: { id: 3, name: 'Gardens' } });
  });
});

describe('RelationshipProvider', () => {
  it('loads a batch in one request and ends every shimmer when one record is gone', async () => {
    fetchMock.mockResolvedValue({
      json: () =>
        Promise.resolve({
          docs: [
            { id: 1, name: 'Kitchens' },
            { id: 3, name: 'Gardens' },
          ],
        }),
      ok: true,
    });

    const { container } = render(
      <RelationshipProvider>
        {[1, 2, 3].map((id) => (
          <div data-row={id} key={id}>
            <RelationshipCell
              cellData={id}
              collectionSlug="pins"
              field={board}
              link={false}
              rowData={{ id }}
            />
          </div>
        ))}
      </RelationshipProvider>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('where%5Bid%5D%5Bin%5D=1%2C2%2C3');

    const rows = [1, 2, 3].map(
      (id) => container.querySelector(`[data-row="${id}"]`)?.textContent ?? '',
    );

    expect({ rows, shimmers: container.querySelectorAll('.fb-shimmer').length }).toEqual({
      rows: ['Kitchens', 'general:untitled - ID: 2', 'Gardens'],
      shimmers: 0,
    });
  });

  it('marks the batch missing when the request fails', async () => {
    fetchMock.mockResolvedValue({ json: () => Promise.resolve({}), ok: false });

    const { container } = render(
      <RelationshipProvider>
        <RelationshipCell
          cellData={5}
          collectionSlug="pins"
          field={board}
          link={false}
          rowData={{ id: 1 }}
        />
      </RelationshipProvider>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toBe('general:untitled - ID: 5');
  });
});

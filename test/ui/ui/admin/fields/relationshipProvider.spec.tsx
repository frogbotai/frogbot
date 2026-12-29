import { act, render, waitFor } from '@testing-library/react';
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
    const kitchens = { id: 1, name: 'Kitchens' };
    const gardens = { id: 3, name: 'Gardens' };
    const state = relationshipReducer(
      {},
      {
        docs: [1, 2, 3].map((value) => ({ relationTo: 'boards', value })),
        type: 'REQUEST',
      },
    );

    expect(
      relationshipReducer(state, {
        docs: [kitchens, gardens],
        idsToLoad: ['1', '2', '3'],
        relationTo: 'boards',
        type: 'ADD_LOADED',
      }).boards,
    ).toEqual({ 1: kitchens, 2: false, 3: gardens });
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

  const boards = async (count: number) => {
    const result = render(
      <RelationshipProvider>
        {Array.from({ length: count }, (_, index) => (
          <div data-row={index + 1} key={index}>
            <RelationshipCell
              cellData={index + 1}
              collectionSlug="pins"
              field={board}
              link={false}
              rowData={{ id: index + 1 }}
            />
          </div>
        ))}
      </RelationshipProvider>,
    );

    await waitFor(() => expect(result.container.querySelector('.fb-shimmer')).toBeNull());

    return (id: number) => result.container.querySelector(`[data-row="${id}"]`)?.textContent;
  };

  const requests = () =>
    fetchMock.mock.calls.map(([url]) => new URL(String(url), 'http://localhost').searchParams);

  const idsOf = (params: URLSearchParams) => params.get('where[id][in]')?.split(',') ?? [];

  const answer = (url: string, gone: string[] = []) => {
    const params = new URL(url, 'http://localhost').searchParams;

    const docs = idsOf(params)
      .filter((id) => !gone.includes(id))
      .slice(0, Number(params.get('limit')))
      .map((id) => ({ id: Number(id), name: `Board ${id}` }));

    return { json: () => Promise.resolve({ docs }), ok: true };
  };

  it.each([
    [250, [250]],
    [251, [250, 1]],
    [600, [250, 250, 100]],
  ])('titles all %i records that load together', async (count, sizes) => {
    fetchMock.mockImplementation((url: string) => Promise.resolve(answer(url)));

    const title = await boards(count);
    const wrong = Array.from({ length: count }, (_, index) => index + 1).filter(
      (id) => title(id) !== `Board ${id}`,
    );

    expect(wrong).toEqual([]);
    expect(requests().map((params) => idsOf(params).length)).toEqual(sizes);
    expect(new Set(requests().flatMap(idsOf)).size).toBe(count);
  });

  it('still marks a record missing when it is gone from a split batch', async () => {
    fetchMock.mockImplementation((url: string) => Promise.resolve(answer(url, ['7', '400'])));

    const title = await boards(500);

    expect([6, 7, 399, 400].map(title)).toEqual([
      'Board 6',
      'general:untitled - ID: 7',
      'Board 399',
      'general:untitled - ID: 400',
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps the titles that loaded when one request of a split batch fails', async () => {
    fetchMock.mockImplementation((url: string) =>
      fetchMock.mock.calls.length === 1
        ? Promise.reject(new Error('offline'))
        : Promise.resolve(answer(url)),
    );

    const title = await boards(300);

    expect([1, 250, 251, 300].map(title)).toEqual([
      'general:untitled - ID: 1',
      'general:untitled - ID: 250',
      'Board 251',
      'Board 300',
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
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

import { act, render } from '@testing-library/react';
import type { ClientField } from 'payload';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  RELATIONSHIP_LOAD_EVENT,
  RelationshipCell,
} from '../../../../../packages/ui/src/admin/fields/RelationshipCell/index.client';
import {
  RelationshipProvider,
  relationshipReducer,
} from '../../../../../packages/ui/src/admin/fields/RelationshipCell/provider.client';

const mocks = vi.hoisted(() => ({ cellRenders: 0, locale: 'en', visible: true }));

vi.mock('@payloadcms/ui', async (importOriginal) => {
  const { Fragment, createElement } = await import('react');
  const translation = { i18n: { language: 'en' }, t: (key: string) => key };
  const config = {
    admin: { dateFormat: 'MMMM do yyyy' },
    collections: [{ admin: { useAsTitle: 'name' }, slug: 'boards' }],
    routes: { admin: '/admin', api: '/api' },
  };

  return {
    ...(await importOriginal<object>()),
    Link: ({ children, href }: { children: ReactNode; href: string }) =>
      createElement('a', { href }, children),
    RelationshipProvider: ({ children }: { children: ReactNode }) =>
      createElement(Fragment, null, children),
    useConfig: () => ({
      config,
      getEntityConfig: ({ collectionSlug }: { collectionSlug: string }) => ({
        admin: { useAsTitle: 'name' },
        slug: collectionSlug,
      }),
    }),
    useDebounce: <T,>(value: T) => value,
    useIntersect: () => {
      mocks.cellRenders += 1;

      return [() => undefined, mocks.visible ? { boundingClientRect: { top: 0 } } : undefined];
    },
    useListRelationships: () => ({ documents: {}, getRelationships: () => undefined }),
    useLocale: () => ({ code: mocks.locale }),
    useTranslation: () => translation,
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
  mocks.locale = 'en';
  mocks.visible = true;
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

  describe('with cells below the fold', () => {
    type Row = { key: string; value: null | number | number[] };

    const answerRequests = () =>
      fetchMock.mockImplementation((url: string) => {
        const query = new URL(url, 'http://localhost').searchParams;
        const ids = (query.get('where[id][in]') ?? '').split(',');
        const locale = query.get('locale') === 'en' ? '' : ` (${query.get('locale')})`;

        return Promise.resolve({
          json: () =>
            Promise.resolve({
              docs: ids
                .filter((id) => id !== '404')
                .map((id) => ({ id: Number(id), name: `Board ${id}${locale}` })),
            }),
          ok: true,
        });
      });

    const table = (rows: Row[]) => (
      <RelationshipProvider>
        {rows.map(({ key, value }) => (
          <div data-row={key} key={key}>
            <RelationshipCell
              cellData={value}
              collectionSlug="pins"
              field={{ ...board, hasMany: Array.isArray(value) } as ClientField}
              link={false}
              rowData={{ id: key }}
            />
          </div>
        ))}
      </RelationshipProvider>
    );

    const show = (container: HTMLElement, key: string) =>
      act(async () => {
        container
          .querySelector(`[data-row="${key}"] .fb-relationship-cell`)
          ?.dispatchEvent(new Event(RELATIONSHIP_LOAD_EVENT));

        await Promise.resolve();
      });

    const text = (container: HTMLElement, key: string) =>
      container.querySelector(`[data-row="${key}"]`)?.textContent;

    const requested = () =>
      fetchMock.mock.calls.map(([url]) =>
        new URL(String(url), 'http://localhost').searchParams.get('where[id][in]'),
      );

    beforeEach(() => {
      mocks.visible = false;
      answerRequests();
    });

    it('redraws only the cells a title is for', async () => {
      const rows = Array.from({ length: 40 }, (_, index) => ({
        key: `r${index}`,
        value: index === 39 ? 0 : index,
      }));

      const { container } = render(table(rows));

      mocks.cellRenders = 0;
      await show(container, 'r0');

      expect(text(container, 'r0')).toBe('Board 0');
      expect(text(container, 'r39')).toBe('Board 0');
      expect(mocks.cellRenders).toBeLessThan(10);
      expect(requested()).toEqual(['0']);
    });

    it('shows every title of a cell with several, one of them already loaded', async () => {
      const { container } = render(
        table([
          { key: 'one', value: 2 },
          { key: 'many', value: [1, 2, 404] },
        ]),
      );

      await show(container, 'one');

      expect(container.querySelectorAll('[data-row="many"] .fb-shimmer')).toHaveLength(2);

      await show(container, 'many');

      expect(text(container, 'many')).toBe('Board 1, Board 2, general:untitled - ID: 404');
      expect(requested()).toEqual(['2', '1,404']);
    });

    it('follows a cell whose record changes, and one added later', async () => {
      const { container, rerender } = render(table([{ key: 'a', value: 1 }]));

      await show(container, 'a');

      await act(async () => {
        rerender(
          table([
            { key: 'a', value: 2 },
            { key: 'late', value: 1 },
          ]),
        );

        await Promise.resolve();
      });

      expect(text(container, 'a')).toBe('Board 2');
      expect(text(container, 'late')).toBe('Board 1');
      expect(requested()).toEqual(['1', '2']);

      await act(async () => {
        rerender(table([{ key: 'a', value: null }]));
        await Promise.resolve();
      });

      expect(text(container, 'a')).toBe('');
    });

    it.each([1, 2, 3, 4, 5])(
      'shows each cell what has loaded, in any order of reveals and edits (seed %i)',
      async (seed) => {
        let state = seed;

        const random = (below: number) => {
          state = (state * 48_271) % 2_147_483_647;

          return state % below;
        };

        const loaded = new Set<number>();
        const revealed = new Set<string>();
        let rows = Array.from({ length: 20 }, (_, index) => ({
          key: `r${index}`,
          value: random(12) + 1,
        }));

        const { container, rerender } = render(table(rows));

        for (let step = 0; step < 30; step += 1) {
          const index = random(rows.length);
          const { key } = rows[index];

          if (random(2)) {
            await show(container, key);
            revealed.add(key);
          } else {
            rows = rows.with(index, { key, value: random(12) + 1 });

            await act(async () => {
              rerender(table(rows));
              await Promise.resolve();
            });
          }

          if (revealed.has(key)) loaded.add(rows[index].value);

          expect(rows.map((row) => text(container, row.key))).toEqual(
            rows.map(({ value }) => (loaded.has(value) ? `Board ${value}` : '')),
          );
        }

        expect(requested().toSorted()).toEqual([...loaded].map(String).toSorted());
      },
    );

    it('loads every title again in a new locale', async () => {
      const rows = [
        { key: 'a', value: 1 },
        { key: 'b', value: 2 },
      ];

      const { container, rerender } = render(table(rows));

      await show(container, 'a');
      await show(container, 'b');
      mocks.locale = 'de';

      await act(async () => {
        rerender(table(rows));
        await Promise.resolve();
      });

      expect(text(container, 'a')).toBe('Board 1 (de)');
      expect(text(container, 'b')).toBe('Board 2 (de)');
      expect(requested()).toEqual(['1', '2', '1,2']);
    });
  });
});

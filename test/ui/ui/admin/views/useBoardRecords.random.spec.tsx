import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useBoardRecords } from '../../../../../packages/ui/src/admin/views/Board/useBoardRecords';

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({
    config: { routes: { api: '/api' } },
    getEntityConfig: () => ({
      admin: { custom: { frogbot: { live: true } }, useAsTitle: 'title' },
      slug: 'tasks',
    }),
  }),
  useListQuery: () => ({ query: {} }),
}));

class FakeEventSource {
  static latest: FakeEventSource | undefined;
  listeners = new Map<string, ((event: MessageEvent<string>) => void)[]>();

  constructor() {
    FakeEventSource.latest = this;
  }

  addEventListener(type: string, listener: (event: MessageEvent<string>) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close() {}

  emit(type: string, data = '') {
    this.listeners.get(type)?.forEach((listener) => listener({ data } as MessageEvent<string>));
  }
}

type Row = { hidden?: boolean; id: string; person: string; title: string; updatedAt: string };

const LIMIT = 3;
const PEOPLE = 8;
const people = Array.from({ length: PEOPLE }, (_, index) => `p${index}`);
const columns = people.map((value) => ({ key: `string:${value}`, label: value, value }));

function createRandom(seed: number) {
  let state = seed;

  return (below: number) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;

    return Math.floor((state / 2 ** 32) * below);
  };
}

const wait = async (ms: number) => {
  for (let left = ms; left > 0; left -= 20) {
    await act(() => vi.advanceTimersByTimeAsync(Math.min(left, 20)));
  }
};

const countCards = (rows: Row[]) =>
  Object.fromEntries(
    people.map((person) => [
      person,
      rows.filter((row) => !row.hidden && row.person === person).length,
    ]),
  );

describe('a board whose columns load as they come near, with random changes made elsewhere', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each(Array.from({ length: 150 }, (_, seed) => seed + 1))(
    'ends with the cards and counts the server has (seed %i)',
    async (seed) => {
      const random = createRandom(seed);
      const minute = Date.parse('2026-12-14T00:00:00.000Z');
      let clock = 0;
      let first = 0;
      let online = true;
      let created = 0;
      let totals: Record<string, number> | undefined;

      const stamp = () => new Date(minute + ++clock * 1000).toISOString();
      const create = (): Row => ({
        id: `c${created++}`,
        person: people[random(PEOPLE)],
        title: `Card ${clock}`,
        updatedAt: stamp(),
      });

      let server = Array.from({ length: 24 }, create);
      const near = () => columns.slice(first, first + 3).map(({ key }) => key);

      vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
        const params = [...new URLSearchParams(String(init.body))];
        const read = (suffix: string) => params.find(([key]) => key.endsWith(suffix))?.[1];
        const ids = read('[id][in]')?.split(',');
        const limit = Number(read('limit'));
        const page = Number(read('page') ?? 1);
        const shown = server.filter(
          (row) => !row.hidden && (ids ? ids.includes(row.id) : row.person === read('[equals]')),
        );

        const body = JSON.stringify({
          docs: ids ? shown : shown.slice((page - 1) * limit, page * limit),
          hasNextPage: !ids && shown.length > page * limit,
        });

        return new Promise<Response>((resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          );

          setTimeout(() => resolve(new Response(body)), 20 + random(1500));
        });
      });

      const countAll = () => {
        totals = countCards(server);
      };

      const { result } = renderHook(() =>
        useBoardRecords({
          collectionSlug: 'tasks',
          columns,
          groupBy: 'person',
          limit: LIMIT,
          near,
          onLiveChange: countAll,
          onLoad: countAll,
        }),
      );

      const tell = (row: Row, operation: string) => {
        if (!online) return;

        act(() =>
          FakeEventSource.latest?.emit(
            'changes',
            JSON.stringify([
              { collection: 'tasks', id: row.id, operation, updatedAt: row.updatedAt },
            ]),
          ),
        );
      };

      const update = (values: () => Partial<Row>) => {
        const index = random(server.length);
        const next = { ...server[index], ...values(), updatedAt: stamp() };

        server = server.with(index, next);
        tell(next, 'update');
      };

      const reconnect = async (ms: number) => {
        if (online) return;

        await act(() => vi.advanceTimersByTimeAsync(ms));
        online = true;
        act(() => FakeEventSource.latest?.emit('open'));
      };

      const steps: (() => Promise<void> | void)[] = [
        () => update(() => ({ title: `Renamed ${clock}` })),
        () => update(() => ({ person: people[random(PEOPLE)] })),
        () => update(() => ({ person: people[random(PEOPLE)] })),
        () => update(() => ({ hidden: random(2) === 0 })),
        () => {
          const row = create();

          server = [row, ...server];
          tell(row, 'create');
        },
        () => {
          const [row] = server.splice(random(server.length), 1);

          server = [...server];
          tell(row, 'delete');
        },
        () => {
          first = random(PEOPLE - 2);
          act(() => result.current.openColumns());
        },
        () => {
          first = random(PEOPLE - 2);
          act(() => result.current.openColumns());
        },
        () => {
          if (online) act(() => FakeEventSource.latest?.emit('error'));
          online = false;
        },
        () => reconnect(5000),
      ];

      act(() => FakeEventSource.latest?.emit('open'));

      for (let step = 0; step < 12; step++) {
        await steps[random(steps.length)]();
        await wait(random(500));
      }

      await reconnect(130_000);

      await wait(10_000);

      const { data, rows } = result.current;
      const loaded = people.filter((person) => data?.columns[`string:${person}`]);

      expect(loaded).toEqual(
        expect.arrayContaining(near().map((key) => key.replace('string:', ''))),
      );

      for (const person of people) {
        const size = (data?.columns[`string:${person}`]?.page ?? 0) * LIMIT;
        const cards = server.filter((row) => !row.hidden && row.person === person);
        const shown = rows.filter((row) => row.person === person);

        expect(shown).toEqual(cards.slice(0, size));
      }

      expect(totals).toEqual(countCards(server));
    },
  );
});

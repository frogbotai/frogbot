import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type RecordRange,
  useRangeRecords,
} from '../../../../../packages/ui/src/admin/views/records/useRangeRecords';

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({
    config: { routes: { api: '/api' } },
    getEntityConfig: () => ({
      admin: { custom: { frogbot: { live: true } }, useAsTitle: 'title' },
      slug: 'tasks',
    }),
  }),
  useListQuery: () => ({ hasActiveFilters: false, query: {} }),
}));

class FakeEventSource {
  static all: FakeEventSource[] = [];
  closed = false;
  listeners = new Map<string, ((event: MessageEvent<string>) => void)[]>();

  constructor(public url: string) {
    FakeEventSource.all.push(this);
  }

  addEventListener(type: string, listener: (event: MessageEvent<string>) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close() {
    this.closed = true;
  }

  emit(type: string, data = '') {
    this.listeners.get(type)?.forEach((listener) => listener({ data } as MessageEvent<string>));
  }
}

type Doc = { dueAt: string; id: number; title: string; updatedAt: string };

type Row = { end?: string; id: string; start?: string; title?: string };

const week = (start: string, end: string): RecordRange => ({ end, key: `week:${start}`, start });
const weekA = week('2026-08-23T00:00:00.000Z', '2026-08-30T00:00:00.000Z');
const weekB = week('2026-08-30T00:00:00.000Z', '2026-09-06T00:00:00.000Z');

describe('calendar range and live changes', () => {
  let server: Doc[];
  let holdIds: boolean;
  const held: (() => void)[] = [];

  beforeEach(() => {
    FakeEventSource.all = [];
    holdIds = false;
    held.length = 0;
    vi.stubGlobal('EventSource', FakeEventSource);

    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        const params = [...new URLSearchParams(String(init.body))];
        const value = (suffix: string) => params.find(([key]) => key.endsWith(suffix))?.[1];
        const ids = value('[id][in]')?.split(',');
        const from = value('[dueAt][greater_than_equal]');
        const to = value('[dueAt][less_than]');
        const docs = server.filter(
          (doc) =>
            (!ids || ids.includes(String(doc.id))) &&
            (!from || doc.dueAt >= from) &&
            (!to || doc.dueAt < to),
        );

        const reply = () =>
          new Response(JSON.stringify({ docs, totalDocs: docs.length }), { status: 200 });

        if (ids && holdIds) {
          return new Promise<Response>((resolve) => held.push(() => resolve(reply())));
        }

        return Promise.resolve(reply());
      }),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('does not add a record fetched for the previous range to the range now shown', async () => {
    server = [
      {
        dueAt: '2026-08-24T12:00:00.000Z',
        id: 1,
        title: 'In A',
        updatedAt: '2026-12-14T00:01:00.000Z',
      },
      {
        dueAt: '2026-08-31T12:00:00.000Z',
        id: 2,
        title: 'In B',
        updatedAt: '2026-12-14T00:01:00.000Z',
      },
    ];

    const { rerender, result } = renderHook(
      ({ range }: { range: RecordRange }) =>
        useRangeRecords<Row>({
          collectionSlug: 'tasks',
          limit: 100,
          normalize: (doc) => ({ ...doc, id: String(doc.id), start: doc.dueAt as string }),
          range,
          rangeWhere: (target) => ({
            dueAt: { greater_than_equal: target.start, less_than: target.end },
          }),
          start: 'dueAt',
        }),
      { initialProps: { range: weekA } },
    );

    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.data?.rows.map(({ id }) => id)).toEqual(['1']);

    holdIds = true;
    server[0] = { ...server[0], title: 'In A, renamed', updatedAt: '2026-12-14T00:02:00.000Z' };

    act(() =>
      FakeEventSource.all[0]?.emit(
        'changes',
        JSON.stringify([
          { collection: 'tasks', id: 1, operation: 'update', updatedAt: server[0].updatedAt },
        ]),
      ),
    );

    await waitFor(() => expect(held.length).toBe(1), { timeout: 3000 });

    rerender({ range: weekB });
    await waitFor(() => expect(result.current.data?.rows.map(({ id }) => id)).toEqual(['2']));

    const loads = () =>
      vi.mocked(fetch).mock.calls.filter(([, init]) => !String(init?.body).includes('[id][in]'))
        .length;

    const before = loads();

    act(() => {
      held.forEach((release) => release());
    });

    await waitFor(() => expect(loads()).toBeGreaterThan(before));

    expect(result.current.data?.rows.map(({ id }) => id)).toEqual(['2']);
  });
});

describe('reviewer findings on range views', () => {
  type Request = { ids?: string[]; release: () => void };

  let server: Doc[];
  let hold: (ids: string[] | undefined) => boolean;
  let requests: Request[];

  const doc = (id: number, dueAt: string, title: string, minute = 1): Doc => ({
    dueAt,
    id,
    title,
    updatedAt: `2026-12-14T00:0${minute}:00.000Z`,
  });

  const render = () =>
    renderHook(
      ({ range }: { range: RecordRange }) =>
        useRangeRecords<Row>({
          collectionSlug: 'tasks',
          limit: 100,
          normalize: (raw) => ({ ...raw, id: String(raw.id), start: raw.dueAt as string }),
          range,
          rangeWhere: (target) => ({
            dueAt: { greater_than_equal: target.start, less_than: target.end },
          }),
          start: 'dueAt',
        }),
      { initialProps: { range: weekA } },
    );

  const pushChange = (id: number, updatedAt: string) =>
    act(() =>
      FakeEventSource.all
        .at(-1)
        ?.emit(
          'changes',
          JSON.stringify([{ collection: 'tasks', id, operation: 'update', updatedAt }]),
        ),
    );

  beforeEach(() => {
    FakeEventSource.all = [];
    requests = [];
    hold = () => false;
    vi.stubGlobal('EventSource', FakeEventSource);

    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        const params = [...new URLSearchParams(String(init.body))];
        const value = (suffix: string) => params.find(([key]) => key.endsWith(suffix))?.[1];
        const ids = value('[id][in]')?.split(',');
        const from = value('[dueAt][greater_than_equal]');
        const to = value('[dueAt][less_than]');
        const docs = server
          .filter(
            (row) =>
              (!ids || ids.includes(String(row.id))) &&
              (!from || row.dueAt >= from) &&
              (!to || row.dueAt < to),
          )
          .map((row) => ({ ...row }));

        const reply = () =>
          new Response(JSON.stringify({ docs, totalDocs: docs.length }), { status: 200 });

        if (hold(ids)) {
          return new Promise<Response>((resolve) =>
            requests.push({ ids, release: () => resolve(reply()) }),
          );
        }

        requests.push({ ids, release: () => undefined });

        return Promise.resolve(reply());
      }),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const loads = () => requests.filter(({ ids }) => !ids).length;

  it('keeps the stream through a range navigation and applies a change pushed meanwhile', async () => {
    server = [doc(1, '2026-08-24T12:00:00.000Z', 'In A'), doc(2, '2026-08-31T12:00:00.000Z', 'B')];

    const { rerender, result } = render();

    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => FakeEventSource.all.at(-1)?.emit('open'));

    hold = (ids) => !ids;
    rerender({ range: weekB });
    await waitFor(() => expect(requests.filter(({ ids }) => !ids).length).toBeGreaterThan(1));

    expect(result.current.data).toBeUndefined();
    expect(FakeEventSource.all.filter(({ closed }) => !closed)).toHaveLength(1);

    server[1] = doc(2, '2026-08-31T12:00:00.000Z', 'B, renamed in the gap', 2);
    pushChange(2, server[1].updatedAt);

    await waitFor(() => expect(requests.some(({ ids }) => ids?.includes('2'))).toBe(true), {
      timeout: 3000,
    });

    hold = () => false;

    act(() => {
      requests.forEach(({ release }) => release());
    });

    await waitFor(() =>
      expect(result.current.data?.rows.find(({ id }) => id === '2')?.title).toBe(
        'B, renamed in the gap',
      ),
    );
  });

  it('does not remove from the new range a record a stale old-range fetch reported missing', async () => {
    server = [doc(1, '2026-08-24T12:00:00.000Z', 'Moving')];

    const { rerender, result } = render();

    await waitFor(() => expect(result.current.status).toBe('ready'));

    server[0] = doc(1, '2026-08-31T12:00:00.000Z', 'Moving', 2);
    hold = (ids) => Boolean(ids);
    pushChange(1, server[0].updatedAt);
    await waitFor(() => expect(requests.some(({ ids }) => ids)).toBe(true), { timeout: 3000 });

    hold = () => false;
    rerender({ range: weekB });
    await waitFor(() => expect(result.current.data?.rows.map(({ id }) => id)).toEqual(['1']));

    const before = loads();

    act(() => {
      requests.forEach(({ release }) => release());
    });

    await waitFor(() => expect(loads()).toBeGreaterThan(before));

    expect(result.current.data?.rows.map(({ id }) => id)).toEqual(['1']);
  });

  it('does not let a slow resync answer overwrite a newer live patch', async () => {
    server = [doc(1, '2026-08-24T12:00:00.000Z', 'Old')];

    const { result } = render();

    await waitFor(() => expect(result.current.status).toBe('ready'));

    hold = (ids) => !ids;
    act(() => FakeEventSource.all.at(-1)?.emit('error'));
    await waitFor(() => expect(FakeEventSource.all.length).toBe(2), { timeout: 3000 });
    act(() => FakeEventSource.all.at(-1)?.emit('open'));
    await waitFor(() => expect(requests.some(({ ids }) => !ids)).toBe(true), { timeout: 3000 });

    hold = () => false;
    server[0] = doc(1, '2026-08-24T12:00:00.000Z', 'New', 2);
    pushChange(1, server[0].updatedAt);

    await waitFor(
      () => expect(result.current.data?.rows.find(({ id }) => id === '1')?.title).toBe('New'),
      { timeout: 3000 },
    );

    const before = loads();

    act(() => {
      requests.forEach(({ release }) => release());
    });

    await waitFor(() => expect(loads()).toBeGreaterThan(before));

    expect(result.current.data?.rows.find(({ id }) => id === '1')?.title).toBe('New');
  });
});

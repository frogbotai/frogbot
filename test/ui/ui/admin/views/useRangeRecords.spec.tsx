import { act, renderHook, waitFor } from '@testing-library/react';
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

type Row = { end?: string; id: string; start?: string };

let collection: Row[] = [];
let sent: URLSearchParams[] = [];

const week = (start: string, end: string, padded = false): RecordRange => ({
  end: padded ? new Date(Date.parse(end) + 86_400_000).toISOString() : end,
  key: `week:${start}`,
  start: padded ? new Date(Date.parse(start) - 86_400_000).toISOString() : start,
  ...(padded ? { visible: { end, start } } : {}),
});

const renderRange = (range: RecordRange, neighbours: RecordRange[] = []) =>
  renderHook(() =>
    useRangeRecords<Row>({
      collectionSlug: 'tasks',
      limit: 100,
      neighbours,
      normalize: (doc) =>
        ({ ...doc, end: doc.endsAt, id: String(doc.id), start: doc.dueAt }) as Row,
      range,
      rangeWhere: () => ({ id: { exists: true } }),
      start: 'dueAt',
    }),
  );

describe('useRangeRecords', () => {
  beforeEach(() => {
    sent = [];

    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        const params = new URLSearchParams(String(init.body));

        sent.push(params);

        const docs = params.get('limit') === '1' ? collection.slice(0, 1) : collection;

        return Promise.resolve(
          new Response(JSON.stringify({ docs, totalDocs: docs.length }), { status: 200 }),
        );
      }),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('is empty when the only row sits in the padding, and looks for the next record from the visible end', async () => {
    collection = [{ dueAt: '2026-08-22T12:00:00.000Z', id: '1' } as unknown as Row];

    const { result } = renderRange(
      week('2026-08-23T00:00:00.000Z', '2026-08-30T00:00:00.000Z', true),
    );

    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.data?.rows).toHaveLength(1);
    expect(result.current.isEmpty).toBe(true);
    expect(result.current.data?.hasAny).toBe(true);
    expect(sent[1]?.get('where[and][0][dueAt][greater_than_equal]')).toBe(
      '2026-08-30T00:00:00.000Z',
    );
  });

  it('is empty when the only row starts at the exclusive end', async () => {
    collection = [{ dueAt: '2026-09-13T00:00:00.000Z', id: '1' } as unknown as Row];

    const { result } = renderRange(week('2026-09-06T00:00:00.000Z', '2026-09-13T00:00:00.000Z'));

    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.isEmpty).toBe(true);
    expect(result.current.data?.next).toBe('2026-09-13T00:00:00.000Z');
  });

  it('prefetches each neighbouring range with one request', async () => {
    vi.useFakeTimers();
    collection = [];

    renderRange(week('2026-09-06T00:00:00.000Z', '2026-09-13T00:00:00.000Z'), [
      week('2026-08-30T00:00:00.000Z', '2026-09-06T00:00:00.000Z'),
      week('2026-09-13T00:00:00.000Z', '2026-09-20T00:00:00.000Z'),
    ]);

    await act(() => vi.advanceTimersByTimeAsync(10));

    const beforeIdle = sent.length;

    await act(() => vi.advanceTimersByTimeAsync(500));

    expect(sent.length - beforeIdle).toBe(2);
  });

  it('breaks sort ties by the start date', async () => {
    collection = [];

    renderHook(() =>
      useRangeRecords<Row>({
        collectionSlug: 'tasks',
        limit: 100,
        normalize: (doc) => ({ ...doc, id: String(doc.id), start: doc.dueAt }) as Row,
        range: week('2026-08-23T00:00:00.000Z', '2026-08-30T00:00:00.000Z'),
        rangeWhere: () => ({ id: { exists: true } }),
        sort: '-priority',
        start: 'dueAt',
      }),
    );

    await waitFor(() => expect(sent.length).toBeGreaterThan(0));

    expect(sent[0]?.get('sort')).toBe('-priority,dueAt');
  });
});

describe('useRangeRecords with live changes', () => {
  class FakeEventSource {
    static all: FakeEventSource[] = [];
    listeners = new Map<string, ((event: MessageEvent<string>) => void)[]>();

    constructor(public url: string) {
      FakeEventSource.all.push(this);
    }

    addEventListener(type: string, listener: (event: MessageEvent<string>) => void) {
      this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
    }

    close() {}

    emit(type: string, data = '') {
      this.listeners.get(type)?.forEach((listener) => listener({ data } as MessageEvent<string>));
    }
  }

  type Doc = { dueAt: string; id: number; title: string; updatedAt: string };

  let server: Doc[];
  let idRequests: string[][];

  const doc = (id: number, title: string, minute = 1): Doc => ({
    dueAt: '2026-08-24T12:00:00.000Z',
    id,
    title,
    updatedAt: `2026-12-14T00:0${minute}:00.000Z`,
  });

  beforeEach(() => {
    FakeEventSource.all = [];
    idRequests = [];
    vi.stubGlobal('EventSource', FakeEventSource);

    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        const params = new URLSearchParams(String(init.body));
        const ids = [...params].find(([key]) => key.endsWith('[id][in]'))?.[1].split(',');

        if (ids) idRequests.push(ids);

        const docs = ids ? server.filter(({ id }) => ids.includes(String(id))) : server;

        return Promise.resolve(
          new Response(JSON.stringify({ docs, totalDocs: docs.length }), { status: 200 }),
        );
      }),
    );
  });

  it('updates, removes and adds the changed records in place for calendar and timeline', async () => {
    server = [doc(1, 'One'), doc(2, 'Two')];

    const { result } = renderRange(week('2026-08-23T00:00:00.000Z', '2026-08-30T00:00:00.000Z'));

    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(FakeEventSource.all[0]?.url).toBe('/api/frogbot/changes?collections=tasks');

    server = [doc(1, 'One, renamed', 2), doc(3, 'Three', 2)];

    act(() =>
      FakeEventSource.all[0]?.emit(
        'changes',
        JSON.stringify(
          [1, 2, 3].map((id) => ({
            collection: 'tasks',
            id,
            operation: id === 3 ? 'create' : 'update',
            updatedAt: '2026-12-14T00:02:00.000Z',
          })),
        ),
      ),
    );

    await waitFor(() =>
      expect(result.current.data?.rows.map((row) => [row.id, (row as Row & Doc).title])).toEqual([
        ['1', 'One, renamed'],
        ['3', 'Three'],
      ]),
    );

    expect(idRequests).toEqual([['1', '2', '3']]);
    expect(result.current.status).toBe('ready');
  });
});

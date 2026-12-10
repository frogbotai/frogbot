import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type RecordRange,
  useRangeRecords,
} from '../../../../../packages/ui/src/admin/views/records/useRangeRecords';

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({
    config: { routes: { api: '/api' } },
    getEntityConfig: () => ({ admin: { useAsTitle: 'title' }, slug: 'tasks' }),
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

import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useBoardTotals } from '../../../packages/ui/src/admin/views/Board/useBoardTotals';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const todo = (count: number) =>
  json({ groups: [{ group: { status: 'todo' }, values: { count } }] });

const renderTotals = () =>
  renderHook(() => useBoardTotals({ api: '/api', collectionSlug: 'tasks', groupBy: 'status' }));

describe('useBoardTotals', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('counts drafts, as the column lists do', async () => {
    const fetch = vi.fn().mockResolvedValue(todo(1));
    vi.stubGlobal('fetch', fetch);
    const { result } = renderTotals();

    await act(() => result.current.refresh());

    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ draft: true });
  });

  it('drops the totals when the aggregate is refused, so headers fall back to loaded counts', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(todo(7))
      .mockResolvedValueOnce(json({ errors: [{ message: 'Forbidden' }] }, 403));

    vi.stubGlobal('fetch', fetch);
    const { result } = renderTotals();

    await act(() => result.current.refresh());

    expect(result.current.totals).toEqual({ 'string:todo': 7 });

    await act(() => result.current.refresh({ where: { priority: { equals: 'high' } } }));

    expect(result.current.totals).toBeUndefined();
  });

  it('keeps newer totals when an older refused request finishes last', async () => {
    let refuse: (response: Response) => void = () => {};

    const fetch = vi
      .fn()
      .mockReturnValueOnce(new Promise<Response>((resolve) => (refuse = resolve)))
      .mockResolvedValueOnce(todo(3));

    vi.stubGlobal('fetch', fetch);
    const { result } = renderTotals();

    let older: Promise<void> = Promise.resolve();

    act(() => {
      older = result.current.refresh();
    });

    await act(() => result.current.refresh());

    await act(async () => {
      refuse(json({}, 400));
      await older;
    });

    expect(result.current.totals).toEqual({ 'string:todo': 3 });
  });
});

describe('useBoardTotals with ColumnTotals', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('adds a registered sum to the one request, and moves it with a card right away', async () => {
    const fetch = vi.fn().mockResolvedValue(
      json({
        groups: [
          { group: { status: 'todo' }, values: { 'amount:sum': 12_400, count: 15 } },
          { group: { status: 'done' }, values: { 'amount:sum': 0, count: 0 } },
        ],
      }),
    );

    vi.stubGlobal('fetch', fetch);
    const { result } = renderTotals();

    act(() => {
      result.current.register('amount', 'sum');
    });

    await act(() => result.current.refresh({ where: undefined }));

    await vi.waitFor(() => expect(result.current.values).toBeDefined());

    expect(JSON.parse(fetch.mock.calls.at(-1)?.[1]?.body).values).toEqual({
      'amount:sum': { sum: 'amount' },
      count: { count: true },
    });

    const todoKey = Object.keys(result.current.totals ?? {}).find((key) => key.includes('todo'))!;
    const doneKey = Object.keys(result.current.totals ?? {}).find((key) => key.includes('done'))!;

    act(() => {
      result.current.adjust(todoKey, -1, { amount: 5000 });
      result.current.adjust(doneKey, 1, { amount: 5000 });
    });

    expect(result.current.values?.[todoKey]?.['amount:sum']).toBe(7400);
    expect(result.current.values?.[doneKey]?.['amount:sum']).toBe(5000);
    expect(result.current.totals?.[todoKey]).toBe(14);
  });
});

describe('useBoardTotals registrations', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps a total in the request while any column still shows it', async () => {
    const fetch = vi.fn().mockImplementation(() => Promise.resolve(todo(1)));

    vi.stubGlobal('fetch', fetch);
    const { result } = renderTotals();
    let undo: () => void = () => undefined;

    act(() => {
      undo = result.current.register('amount', 'sum');
      result.current.register('amount', 'sum');
    });

    act(() => undo());
    await act(() => result.current.refresh());

    expect(JSON.parse(fetch.mock.calls.at(-1)?.[1]?.body).values).toHaveProperty(['amount:sum']);
  });
});

describe('useBoardTotals filters', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("says its totals are stale until the new load's arrive", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(todo(1))),
    );

    const { result } = renderTotals();
    let loading: Promise<void> | undefined;

    act(() => {
      loading = result.current.refresh({ where: { b: 2 } });
    });

    expect(result.current.stale).toBe(true);

    await act(() => loading);

    expect(result.current.stale).toBe(false);
  });

  it("sends the latest load's filter on later refreshes, including none once it is cleared", async () => {
    const fetch = vi.fn().mockImplementation(() => Promise.resolve(todo(1)));

    vi.stubGlobal('fetch', fetch);
    const { result } = renderTotals();

    await act(() => result.current.refresh({ where: { b: 2 } }));
    await act(() => result.current.refresh());
    await act(() => result.current.refresh({ where: undefined }));
    await act(() => result.current.refresh());

    expect(
      fetch.mock.calls.map((call) => {
        const body = JSON.parse(String((call[1] as RequestInit).body)) as { where?: unknown };

        return body.where ?? null;
      }),
    ).toEqual([{ b: 2 }, { b: 2 }, null, null]);
  });
});

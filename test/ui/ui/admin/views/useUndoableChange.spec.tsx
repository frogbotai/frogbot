import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const toast = vi.hoisted(() =>
  Object.assign(vi.fn(), { dismiss: vi.fn(), error: vi.fn(), success: vi.fn() }),
);

const i18n = { language: 'en', t: (key: string) => key };
const config = { routes: { api: '/api' } };

vi.mock('@payloadcms/ui', () => ({
  toast,
  useConfig: () => ({ config, getEntityConfig: () => ({ labels: {} }) }),
  useTranslation: () => ({ i18n }),
}));

const { UndoConflictError, useUndoableChange } =
  await import('../../../../../packages/ui/src/admin/views/undo/useUndoableChange.js');

type Call = { body?: unknown; method: string; url: string };

let calls: Call[];
let updatedAt: string;

beforeEach(() => {
  calls = [];
  updatedAt = 'after';

  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';

      calls.push({
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
        method,
        url,
      });

      return Promise.resolve(Response.json(method === 'GET' ? { updatedAt } : { doc: { id: 1 } }));
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  toast.error.mockClear();
});

describe('useUndoableChange', () => {
  it('saves the captured paths back through the save queue and hands back the doc', async () => {
    const onReverted = vi.fn();
    const { result } = renderHook(() => useUndoableChange());
    const change = result.current.record({
      before: { status: 'todo' },
      collectionSlug: 'tasks',
      id: 1,
      onReverted,
      save: { extraQuery: { trash: true } },
    });

    await change.revert(change.before, change.since);

    expect(calls).toEqual([expect.objectContaining({ body: { status: 'todo' }, method: 'PATCH' })]);
    expect(calls[0]?.url).toContain('/api/tasks/1?depth=0&trash=true');
    expect(onReverted).toHaveBeenCalledWith({ id: 1 });
  });

  it('refuses when the record changed after the change it would undo', async () => {
    updatedAt = 'someone else';

    const { result } = renderHook(() => useUndoableChange());
    const change = result.current.record({
      before: { start: 'mon' },
      collectionSlug: 'events',
      id: 2,
      since: 'after',
    });

    await expect(change.revert(change.before, change.since)).rejects.toBeInstanceOf(
      UndoConflictError,
    );
    expect(calls.map(({ method }) => method)).toEqual(['GET']);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('undoes a create by trashing the record where the collection has trash', async () => {
    const { result } = renderHook(() => useUndoableChange());
    const trashed = result.current.remove({ collectionSlug: 'tasks', id: 3, trash: true });
    const deleted = result.current.remove({ collectionSlug: 'notes', id: 4, trash: false });

    await trashed.revert(null);
    await deleted.revert(null);

    expect(calls[0]).toMatchObject({ body: { deletedAt: expect.any(String) }, method: 'PATCH' });
    expect(calls[1]).toMatchObject({ method: 'DELETE', url: '/api/notes/4' });
  });

  it('undoes two edits of one record in the language each was made in, newest first', async () => {
    const { result } = renderHook(() => useUndoableChange());
    const edit = (locale: string, before: Record<string, string>, since: string) =>
      result.current.offer({
        changes: [
          result.current.record({
            before,
            collectionSlug: 'tasks',
            id: 1,
            save: { extraQuery: { locale } },
            since,
          }),
        ],
        kind: 'edited',
        label: (count) => `${count} edited`,
        view: 'languages',
      });

    act(() => {
      edit('en', { title: 'Hello' }, 'first');
      edit('de', { note: 'Notiz', title: 'Hallo' }, 'second');
      edit('de', { title: 'Hallo!' }, 'after');
    });

    const [label, options] = toast.mock.calls.at(-1) as [
      string,
      { action: ReactElement<{ onUndo: () => void }> },
    ];

    expect(label).toBe('1 edited');

    act(() => options.action.props.onUndo());

    await waitFor(() => expect(calls).toHaveLength(3));

    expect(calls.map(({ body, url }) => ({ body, url }))).toEqual([
      { body: undefined, url: '/api/tasks/1?depth=0&select[updatedAt]=true' },
      { body: { note: 'Notiz', title: 'Hallo' }, url: '/api/tasks/1?depth=0&locale=de' },
      { body: { title: 'Hello' }, url: '/api/tasks/1?depth=0&locale=en' },
    ]);
  });

  it('a merged undo with one conflict and one offline failure still offers Retry for the offline one', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (url.includes('/events/1')) {
          return Promise.resolve(Response.json({ updatedAt: 'someone else' }));
        }

        if (init?.method === 'PATCH') return Promise.reject(new TypeError('Failed to fetch'));

        return Promise.resolve(Response.json({ updatedAt: 'ours' }));
      }),
    );

    const { result } = renderHook(() => useUndoableChange());

    act(() => {
      result.current.offer({
        changes: [
          result.current.record({
            before: { start: 'mon' },
            collectionSlug: 'events',
            id: 1,
            since: 'ours',
          }),
          result.current.record({
            before: { start: 'tue' },
            collectionSlug: 'events',
            id: 2,
            since: 'ours',
          }),
        ],
        kind: 'moved',
        label: (n) => `${n} moved`,
        view: 'breakit:events',
      });
    });

    const [, options] = toast.mock.calls.at(-1) as [
      string,
      { action: ReactElement<{ onUndo: () => void }> },
    ];

    act(() => options.action.props.onUndo());

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          action: expect.objectContaining({ label: 'frogbot:toastRetry' }),
        }),
      ),
    );

    expect(toast).toHaveBeenCalledWith(
      expect.stringMatching(/^.rogbot:toastUndoConflict$/),
      expect.anything(),
    );
  });
});

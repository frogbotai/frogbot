import { renderHook } from '@testing-library/react';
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
});

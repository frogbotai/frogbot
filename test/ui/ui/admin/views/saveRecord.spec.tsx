import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const toast = vi.hoisted(() =>
  Object.assign(vi.fn(), { dismiss: vi.fn(), error: vi.fn(), success: vi.fn() }),
);

const i18n = { language: 'en', t: (key: string) => key };
const config = { routes: { api: '/api' } };
const getEntityConfig = () => ({ labels: { plural: 'Tasks', singular: 'Task' } });

vi.mock('@payloadcms/ui', () => ({
  toast,
  useConfig: () => ({ config, getEntityConfig }),
  useTranslation: () => ({ i18n }),
}));

const { useSaveRecord } =
  await import('../../../../../packages/ui/src/admin/views/records/saveRecord.js');

const { useUndoableChange } =
  await import('../../../../../packages/ui/src/admin/views/undo/useUndoableChange.js');

type Sent = { body?: unknown; method: string; url: string };

let sent: Sent[];
let answerFirst: () => void;
let refused: string | undefined;

beforeEach(() => {
  sent = [];
  refused = undefined;

  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const body = init?.body ? (JSON.parse(String(init.body)) as object) : undefined;
      const answer = () =>
        body && refused && refused in body
          ? Response.json({ errors: [{ message: 'No' }] }, { status: 400 })
          : Response.json({ doc: { ...body, id: 1 } });

      sent.push({ body, method: init?.method ?? 'GET', url });

      if (sent.length > 1) return Promise.resolve(answer());

      return new Promise<Response>((resolve) => {
        answerFirst = () => resolve(answer());
      });
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

describe('saves of one record that wait for each other', () => {
  it('keep their own query, in the order they were made', async () => {
    const save = renderHook(() => useSaveRecord()).result.current;
    const saves = [
      save({ collectionSlug: 'tasks', id: 1, patch: { status: 'doing' } }),
      save({
        collectionSlug: 'tasks',
        extraQuery: { locale: 'de' },
        id: 1,
        patch: { title: 'Hallo' },
      }),
      save({ collectionSlug: 'tasks', id: 1, patch: { status: 'done' } }),
      save({ collectionSlug: 'tasks', id: 1, patch: { title: 'Hello' } }),
    ];

    expect(sent).toHaveLength(1);

    await act(async () => {
      answerFirst();
      await Promise.all(saves);
    });

    expect(sent).toEqual([
      { body: { status: 'doing' }, method: 'PATCH', url: '/api/tasks/1?depth=0' },
      { body: { title: 'Hallo' }, method: 'PATCH', url: '/api/tasks/1?depth=0&locale=de' },
      { body: { status: 'done', title: 'Hello' }, method: 'PATCH', url: '/api/tasks/1?depth=0' },
    ]);
  });

  it('never lose a change to the undo that deletes the record, or the delete to a change', async () => {
    const save = renderHook(() => useSaveRecord()).result.current;
    const { remove } = renderHook(() => useUndoableChange()).result.current;
    const undo = remove({ collectionSlug: 'tasks', id: 1, trash: false });
    const saves = [
      save({ collectionSlug: 'tasks', id: 1, patch: { status: 'doing' } }),
      save({ collectionSlug: 'tasks', id: 1, patch: { status: 'done' } }),
      undo.revert(null),
      save({ collectionSlug: 'tasks', id: 1, patch: { title: 'Hello' } }),
    ];

    await act(async () => {
      answerFirst();
      await Promise.all(saves);
    });

    expect(sent.map(({ body, method }) => ({ body, method }))).toEqual([
      { body: { status: 'doing' }, method: 'PATCH' },
      { body: { status: 'done' }, method: 'PATCH' },
      { body: undefined, method: 'DELETE' },
      { body: { title: 'Hello' }, method: 'PATCH' },
    ]);
  });

  it('stand apart when one is refused: only those sent the same way fail with it', async () => {
    refused = 'title';

    const save = renderHook(() => useSaveRecord()).result.current;
    const { remove } = renderHook(() => useUndoableChange()).result.current;
    const undo = remove({ collectionSlug: 'tasks', id: 1, trash: false });
    const german = { collectionSlug: 'tasks', extraQuery: { locale: 'de' }, id: 1 };
    const saves = [
      save({ ...german, patch: { title: 'Zu lang' } }),
      save({ ...german, patch: { note: 'Notiz' } }),
      save({ collectionSlug: 'tasks', id: 1, patch: { status: 'done' } }),
      undo.revert(null),
    ];

    const settled = Promise.allSettled(saves);

    await act(async () => {
      answerFirst();
      await settled;
    });

    expect((await settled).map(({ status }) => status)).toEqual([
      'rejected',
      'rejected',
      'fulfilled',
      'fulfilled',
    ]);
    expect(sent.map(({ body, method }) => body ?? method)).toEqual([
      { title: 'Zu lang' },
      { status: 'done' },
      'DELETE',
    ]);
  });
});

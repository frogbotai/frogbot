import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const toast = vi.hoisted(() =>
  Object.assign(vi.fn(), { dismiss: vi.fn(), error: vi.fn(), success: vi.fn() }),
);

const i18n = {
  language: 'en',
  t: (key: string, vars?: Record<string, unknown>) =>
    vars ? `${key} ${JSON.stringify(vars)}` : key,
};

const config = { routes: { api: '/api' } };
const labels = { plural: 'Tasks', singular: 'Task' };
const getEntityConfig = () => ({ labels });

vi.mock('@payloadcms/ui', () => ({
  toast,
  useConfig: () => ({ config, getEntityConfig }),
  useTranslation: () => ({ i18n }),
}));

const { useMoveRecord } =
  await import('../../../../../packages/ui/src/admin/views/records/useMoveRecord.js');

type Move = Parameters<ReturnType<typeof useMoveRecord>>[0];

type Patch = { body: Record<string, unknown>; url: string };

let failing: boolean;
let patches: Patch[];

beforeEach(() => {
  failing = false;
  patches = [];

  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      if (init?.method !== 'PATCH') return Promise.resolve(Response.json({ updatedAt: 'after' }));

      const body = JSON.parse(String(init.body)) as Record<string, unknown>;

      patches.push({ body, url });

      if (failing) {
        return Promise.resolve(Response.json({ errors: [{ message: 'No' }] }, { status: 400 }));
      }

      const id = Number(/\/(\d+)\?/.exec(url)?.[1]);

      return Promise.resolve(
        Response.json({ doc: { ...body, id, savedBy: 'server', updatedAt: 'after' } }),
      );
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  toast.mockClear();
  toast.error.mockClear();
});

const setup = (view: string) =>
  renderHook(() => useMoveRecord({ collectionSlug: 'tasks', view })).result.current;

const toFriday = (more: Partial<Move> = {}): Move => ({
  before: { day: 'Monday' },
  id: 1,
  onSaved: vi.fn(),
  patch: { day: 'Friday' },
  target: ({ day }) => String(day),
  title: 'Fix login',
  ...more,
});

const lastLabel = () => String(toast.mock.calls.at(-1)?.[0]);

const pressUndo = () => {
  const [, options] = toast.mock.calls.at(-1) as [
    string,
    { action: ReactElement<{ onUndo: () => void }> },
  ];

  act(() => options.action.props.onUndo());
};

describe('useMoveRecord', () => {
  it('saves only the patch at depth 1 and hands back the saved document', async () => {
    const move = setup('saves');
    const onSaved = vi.fn();
    const saved = { day: 'Friday', id: 1, savedBy: 'server', updatedAt: 'after' };

    await expect(move(toFriday({ onSaved }))).resolves.toEqual(saved);

    expect(patches).toEqual([{ body: { day: 'Friday' }, url: '/api/tasks/1?depth=1' }]);
    expect(onSaved).toHaveBeenCalledWith(saved);
  });

  it.each([
    [undefined, 'frogbot:toastMoved'],
    ['resized', 'frogbot:toastResized'],
    ['scheduled', 'frogbot:toastScheduled'],
  ] as const)('words one %s record, then counts several in one toast', async (kind, key) => {
    const move = setup(`words-${key}`);

    await move(toFriday({ kind }));

    expect(lastLabel()).toBe(`${key} ${JSON.stringify({ target: 'Friday', title: 'Fix login' })}`);

    await move(toFriday({ id: 2, kind }));

    expect(lastLabel()).toBe(`${key}Many ${JSON.stringify({ count: 2, objects: 'tasks' })}`);
  });

  it('puts the record back on Undo, then runs onUndone', async () => {
    const move = setup('undo');
    const onSaved = vi.fn();
    const onUndone = vi.fn();

    await move(toFriday({ onSaved, onUndone }));
    pressUndo();

    await waitFor(() => expect(onUndone).toHaveBeenCalledOnce());

    expect(patches.at(-1)).toEqual({ body: { day: 'Monday' }, url: '/api/tasks/1?depth=1' });
    expect(onSaved).toHaveBeenLastCalledWith(expect.objectContaining({ day: 'Monday', id: 1 }));
  });

  it('gives the record Undo saved to onReverted instead when the view passes one', async () => {
    const move = setup('reverted');
    const onReverted = vi.fn();
    const onSaved = vi.fn();

    await move(toFriday({ onReverted, onSaved }));
    pressUndo();

    await waitFor(() =>
      expect(onReverted).toHaveBeenCalledWith(expect.objectContaining({ day: 'Monday' })),
    );

    expect(onSaved).toHaveBeenCalledOnce();
  });

  it('offers no Undo when the save fails, and Retry makes the same move again', async () => {
    const move = setup('fails');
    const onSaved = vi.fn();

    failing = true;

    await expect(move(toFriday({ onSaved }))).rejects.toThrow('No');

    expect(onSaved).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();

    const [, options] = toast.error.mock.calls.at(-1) as [
      string,
      { action: { onClick: () => void } },
    ];

    failing = false;
    act(() => options.action.onClick());

    await waitFor(() => expect(toast).toHaveBeenCalledOnce());

    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ day: 'Friday' }));
  });
});

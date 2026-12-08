import { describe, expect, it, vi } from 'vitest';

import {
  createUndoToasts,
  UNDO_CLOSE_DELAY,
  UNDO_LIFE,
  type UndoChange,
  type UndoOffer,
  type UndoToastState,
} from '../../../../../packages/ui/src/admin/views/undo/undoToasts.js';

function clock() {
  let now = 0;
  let next = 1;
  const timers = new Map<number, { at: number; run: () => void }>();

  return {
    advance(ms: number) {
      now += ms;

      for (const [id, timer] of [...timers].sort(([, a], [, b]) => a.at - b.at)) {
        if (timer.at > now || !timers.has(id)) continue;
        timers.delete(id);
        timer.run();
      }
    },
    timers: {
      clear: (id: number) => void timers.delete(id),
      set: (run: () => void, ms: number) => {
        timers.set(next, { at: now + ms, run });

        return next++;
      },
    },
  };
}

function setup() {
  const time = clock();
  const shown = new Map<string, UndoToastState>();
  const dismissed: string[] = [];
  const fail = vi.fn<(error: unknown, count: number, retry: () => void) => void>();
  const toasts = createUndoToasts({
    dismiss: (id) => {
      dismissed.push(id);
      shown.delete(id);
    },
    fail,
    render: (toast) => shown.set(toast.id, toast),
    timers: time.timers,
  });

  return { dismissed, fail, shown, time, toasts };
}

function change(key: string, before: unknown, revert = vi.fn(() => Promise.resolve())): UndoChange {
  return { before, key, revert };
}

function offer(changes: UndoChange[], kind: UndoOffer['kind'] = 'moved'): UndoOffer {
  return {
    changes,
    kind,
    label: (count) => (count > 1 ? `${count} tasks ${kind}` : `Task ${kind}`),
    view: 'board:tasks',
  };
}

describe('undo toasts', () => {
  it('merges changes of one kind on one view into one toast and restarts its 5 s', () => {
    const { dismissed, shown, time, toasts } = setup();

    const id = toasts.push(offer([change('tasks:1', 'todo')]));

    time.advance(4000);
    toasts.push(offer([change('tasks:2', 'todo')]));
    toasts.push(offer([change('tasks:3', 'doing')]));

    expect(shown.get(id)).toMatchObject({ count: 3, label: '3 tasks moved' });

    time.advance(UNDO_LIFE - 1);

    expect(dismissed).toEqual([]);

    time.advance(1);

    expect(dismissed).toEqual([id]);
  });

  it('stacks different kinds beside each other', () => {
    const { shown, toasts } = setup();

    toasts.push(offer([change('tasks:1', 'todo')], 'moved'));
    toasts.push(offer([change('tasks:2', null)], 'deleted'));

    expect([...shown.values()].map((toast) => toast.label)).toEqual(['Task moved', 'Task deleted']);
  });

  it('keeps the first before and the latest revert when one record changes twice', async () => {
    const { toasts } = setup();
    const first = vi.fn(() => Promise.resolve());
    const latest = vi.fn(() => Promise.resolve());

    const id = toasts.push(offer([change('tasks:1', 'todo', first)]));

    toasts.push(offer([{ ...change('tasks:1', 'doing', latest), since: 'b' }]));
    await toasts.undo(id);

    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledWith('todo', 'b');
  });

  it('pauses while hovered and restarts the full 5 s on leave', () => {
    const { dismissed, time, toasts } = setup();

    const id = toasts.push(offer([change('tasks:1', 'todo')]));

    time.advance(4000);
    toasts.pause(id);
    time.advance(60_000);

    expect(dismissed).toEqual([]);

    toasts.resume(id);
    time.advance(UNDO_LIFE - 1);

    expect(dismissed).toEqual([]);

    time.advance(1);

    expect(dismissed).toEqual([id]);
  });

  it('shows Undoing, reverts every merged record, then closes after 600 ms', async () => {
    const { dismissed, shown, time, toasts } = setup();
    const reverts = [vi.fn(() => Promise.resolve()), vi.fn(() => Promise.resolve())];
    const onUndone = vi.fn();

    const id = toasts.push({
      ...offer([change('tasks:1', 'todo', reverts[0]), change('tasks:2', 'todo', reverts[1])]),
      onUndone,
    });

    const undoing = toasts.undo(id);

    expect(shown.get(id)?.status).toBe('undoing');

    await undoing;

    expect(reverts[0]).toHaveBeenCalledWith('todo', undefined);
    expect(reverts[1]).toHaveBeenCalledWith('todo', undefined);
    expect(onUndone).toHaveBeenCalledOnce();

    time.advance(UNDO_CLOSE_DELAY - 1);

    expect(dismissed).toEqual([]);

    time.advance(1);

    expect(dismissed).toEqual([id]);
  });

  it('reports failed records with a Retry that reverts only those', async () => {
    const { dismissed, fail, toasts } = setup();
    const ok = vi.fn(() => Promise.resolve());
    const broken = vi
      .fn<() => Promise<undefined>>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue(undefined);

    const id = toasts.push(
      offer([change('tasks:1', 'todo', ok), change('tasks:2', 'todo', broken)]),
    );

    await toasts.undo(id);

    expect(dismissed).toEqual([id]);
    expect(fail).toHaveBeenCalledExactlyOnceWith(expect.any(TypeError), 1, expect.any(Function));

    fail.mock.calls[0]?.[2]();
    await vi.waitFor(() => expect(broken).toHaveBeenCalledTimes(2));

    expect(ok).toHaveBeenCalledOnce();
  });

  it('reverts the newest change first, one at a time', async () => {
    const { toasts } = setup();
    const order: string[] = [];
    const track = (key: string) => () => {
      order.push(`start ${key}`);

      return Promise.resolve().then(() => void order.push(`end ${key}`));
    };

    const id = toasts.push(offer([change('tasks:1', 'todo', vi.fn(track('1')))]));

    toasts.push(offer([change('tasks:2', 'todo', vi.fn(track('2')))]));
    await toasts.undo(id);

    expect(order).toEqual(['start 2', 'end 2', 'start 1', 'end 1']);
  });

  it('ignores a second Undo while the first runs', async () => {
    const { toasts } = setup();
    const revert = vi.fn(() => Promise.resolve());

    const id = toasts.push(offer([change('tasks:1', 'todo', revert)]));

    await Promise.all([toasts.undo(id), toasts.undo(id)]);

    expect(revert).toHaveBeenCalledOnce();
  });
});

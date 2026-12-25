import { describe, expect, it } from 'vitest';

import { mergeColumnPages } from '../../../../../packages/ui/src/admin/views/Board/data.js';
import { mergePaths } from '../../../../../packages/ui/src/admin/views/cells.js';
import {
  createSaveQueue,
  type SavePatch,
} from '../../../../../packages/ui/src/admin/views/records/saveQueue.js';

type Doc = { id: string } & SavePatch;

function server() {
  const sent: SavePatch[] = [];
  const answers: { reject: (error: unknown) => void; resolve: (doc: Doc) => void }[] = [];

  const send = (patch: SavePatch) =>
    new Promise<Doc>((resolve, reject) => {
      sent.push(patch);
      answers.push({ reject, resolve });
    });

  return { answers, send, sent };
}

describe('createSaveQueue', () => {
  it('sends one save per record at a time and the latest waiting change after it', async () => {
    const queue = createSaveQueue<Doc>();
    const api = server();

    const first = queue.save({
      key: 'tasks:1',
      patch: { start: 'a' },
      send: api.send,
      sentAs: 'PATCH',
    });

    const second = queue.save({
      key: 'tasks:1',
      patch: { start: 'b' },
      send: api.send,
      sentAs: 'PATCH',
    });

    const third = queue.save({
      key: 'tasks:1',
      patch: { start: 'c' },
      send: api.send,
      sentAs: 'PATCH',
    });

    expect(api.sent).toEqual([{ start: 'a' }]);

    expect(queue.isPending('tasks:1')).toBe(true);

    api.answers[0]?.resolve({ id: '1', start: 'a' });

    await expect(first).resolves.toEqual({ id: '1', start: 'a' });

    expect(api.sent).toEqual([{ start: 'a' }, { start: 'c' }]);

    api.answers[1]?.resolve({ id: '1', start: 'c' });

    await expect(second).resolves.toEqual({ id: '1', start: 'c' });
    await expect(third).resolves.toEqual({ id: '1', start: 'c' });
    expect(queue.pending()).toBe(0);
  });

  it('lets different records save at the same time', () => {
    const queue = createSaveQueue<Doc>();
    const api = server();

    void queue.save({ key: 'tasks:1', patch: { a: 1 }, send: api.send, sentAs: 'PATCH' });
    void queue.save({ key: 'tasks:2', patch: { a: 2 }, send: api.send, sentAs: 'PATCH' });

    expect(api.sent).toEqual([{ a: 1 }, { a: 2 }]);
    expect(queue.pending()).toBe(2);
  });

  it('merges waiting changes to different paths into one request', async () => {
    const queue = createSaveQueue<Doc>();
    const api = server();

    const first = queue.save({ key: 'k', patch: { done: true }, send: api.send, sentAs: 'PATCH' });

    void queue.save({
      key: 'k',
      patch: { dates: { start: 'x' } },
      send: api.send,
      sentAs: 'PATCH',
    });

    void queue.save({ key: 'k', patch: { dates: { end: 'y' } }, send: api.send, sentAs: 'PATCH' });

    api.answers[0]?.resolve({ id: 'k' });
    await first;

    expect(api.sent[1]).toEqual({ dates: { end: 'y', start: 'x' } });
  });

  it('drops the waiting change when a save fails and rejects every caller', async () => {
    const queue = createSaveQueue<Doc>();
    const api = server();

    const first = queue.save({ key: 'k', patch: { a: 1 }, send: api.send, sentAs: 'PATCH' });
    const second = queue.save({ key: 'k', patch: { a: 2 }, send: api.send, sentAs: 'PATCH' });

    api.answers[0]?.reject(new Error('Nope'));

    await expect(first).rejects.toThrow('Nope');
    await expect(second).rejects.toThrow('Nope');
    expect(api.sent).toHaveLength(1);
    expect(queue.pending()).toBe(0);
  });

  it('tells subscribers when the number of pending records changes', async () => {
    const queue = createSaveQueue<Doc>();
    const api = server();
    const counts: number[] = [];

    queue.subscribe(() => counts.push(queue.pending()));

    const saved = queue.save({ key: 'k', patch: {}, send: api.send, sentAs: 'PATCH' });

    api.answers[0]?.resolve({ id: 'k' });
    await saved;

    expect(counts).toEqual([1, 0]);
  });
});

describe('mergePaths', () => {
  it('merges nested groups and replaces every other value', () => {
    expect(mergePaths({ a: { b: 1, c: 2 }, list: [1] }, { a: { c: 3 }, list: [2] })).toEqual({
      a: { b: 1, c: 3 },
      list: [2],
    });
  });
});

describe('mergeColumnPages', () => {
  type Row = { id: string; status: string; title?: string };

  const groupKey = (row: Row) => row.status;

  it('removes stale rows of the refetched columns, keeps fresh docs and leaves others alone', () => {
    const rows: Row[] = [
      { id: 'a', status: 'todo' },
      { id: 'stale', status: 'done' },
      { id: 'other', status: 'doing' },
    ];

    const merged = mergeColumnPages({
      groupKey,
      pages: [{ docs: [{ id: 'a', status: 'done', title: 'fresh' }], key: 'done' }],
      rows,
    });

    expect(merged).toEqual([
      { id: 'other', status: 'doing' },
      { id: 'a', status: 'done', title: 'fresh' },
    ]);
  });

  it("keeps the moved card when its column's first page doesn't hold it", () => {
    const merged = mergeColumnPages({
      groupKey,
      movedId: 'a',
      pages: [{ docs: [{ id: 'b', status: 'done' }], key: 'done' }],
      rows: [{ id: 'a', status: 'done' }],
    });

    expect(merged.map(({ id }) => id)).toEqual(['b', 'a']);
  });

  it('keeps one copy of a card that two refetched pages both hold', () => {
    const merged = mergeColumnPages({
      groupKey,
      movedId: 'x',
      pages: [
        { docs: [{ id: 'x', status: 'todo' }], key: 'todo' },
        { docs: [{ id: 'x', status: 'done' }], key: 'done' },
      ],
      rows: [{ id: 'x', status: 'todo' }],
    });

    expect(merged.filter((row) => row.id === 'x')).toEqual([{ id: 'x', status: 'todo' }]);
  });
});

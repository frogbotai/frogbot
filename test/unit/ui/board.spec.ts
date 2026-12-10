import { describe, expect, it } from 'vitest';

import { edgeScrollStep } from '../../../packages/ui/src/board/dragFeel.js';
import {
  boardHeaderId,
  boardPointer,
  groupBoardRows,
  hideEmptyNoValue,
  hintSpot,
  isBoardNoopDrop,
  resolveBoardDrop,
  resolveBoardPlacement,
  resolveBoardTarget,
} from '../../../packages/ui/src/board/useBoard.js';

describe('useBoard', () => {
  it('groups rows in column order and adds uncategorized', () => {
    const result = groupBoardRows({
      columns: [
        { key: 'review', label: 'Review' },
        { key: 'done', label: 'Done' },
      ],
      getId: (row: { id: string }) => row.id,
      groupBy: (row: { stage?: string }) => row.stage,
      rows: [{ id: '1', stage: 'done' }, { id: '2' }],
    });

    expect(result.map(({ key, rows }) => [key, rows.length])).toEqual([
      ['review', 0],
      ['done', 1],
      ['', 1],
    ]);
  });

  it('hides the no-value column only while it is empty on the page and in total', () => {
    const columns = [
      { key: 'todo', rows: [] },
      { key: '', rows: [] },
    ];

    expect(hideEmptyNoValue(columns).map(({ key }) => key)).toEqual(['todo']);
    expect(hideEmptyNoValue(columns, { '': 0, todo: 0 }).map(({ key }) => key)).toEqual(['todo']);
    expect(hideEmptyNoValue(columns, { '': 2 }).map(({ key }) => key)).toEqual(['todo', '']);

    expect(hideEmptyNoValue([{ key: '', rows: [{ id: '1' }] }]).map(({ key }) => key)).toEqual([
      '',
    ]);
  });

  it('applies optimistic group overrides', () => {
    const result = groupBoardRows({
      columns: [
        { key: 'review', label: 'Review' },
        { key: 'done', label: 'Done' },
      ],
      getId: (value) => value.id,
      groupBy: (value) => value.stage,
      groupOverrides: { '1': 'done' },
      rows: [{ id: '1', stage: 'review' }],
    });

    expect(result.map(({ rows }) => rows.length)).toEqual([0, 1, 0]);
  });

  it('applies optimistic order overrides within a column', () => {
    const result = groupBoardRows({
      columns: [{ key: 'review', label: 'Review' }],
      getId: (value) => value.id,
      groupBy: (value) => value.stage,
      orderOverrides: { review: ['2', '1'] },
      rows: [
        { id: '1', stage: 'review' },
        { id: '2', stage: 'review' },
      ],
    });

    expect(result[0].rows.map(({ id }) => id)).toEqual(['2', '1']);
  });

  it('resolves intra-column drop order and neighbours', () => {
    const rows = [{ id: '1' }, { id: '2' }, { id: '3' }];
    const getId = ({ id }: { id: string }) => id;
    const toEnd = resolveBoardDrop({ activeId: '1', getId, index: 3, rows });

    expect(toEnd.order).toEqual(['2', '3', '1']);
    expect(toEnd.before).toEqual({ id: '3' });
    expect(toEnd.after).toBeUndefined();

    const toTop = resolveBoardDrop({ activeId: '3', getId, index: 0, rows });

    expect(toTop.order).toEqual(['3', '1', '2']);
    expect(toTop.before).toBeUndefined();
    expect(toTop.after).toEqual({ id: '1' });

    const between = resolveBoardDrop({ activeId: '1', getId, index: 2, rows });

    expect(between.order).toEqual(['2', '1', '3']);
    expect(between.before).toEqual({ id: '2' });
    expect(between.after).toEqual({ id: '3' });
  });

  it('resolves cross-column drop order and neighbours', () => {
    const result = resolveBoardDrop({
      activeId: '1',
      getId: ({ id }) => id,
      index: 1,
      rows: [{ id: '2' }, { id: '3' }],
    });

    expect(result.order).toEqual(['2', '1', '3']);
    expect(result.before).toEqual({ id: '2' });
    expect(result.after).toEqual({ id: '3' });
  });

  it('treats drops adjacent to the source slot as no-ops', () => {
    expect(isBoardNoopDrop({ index: 1, sourceIndex: 1 })).toBe(true);
    expect(isBoardNoopDrop({ index: 2, sourceIndex: 1 })).toBe(true);
    expect(isBoardNoopDrop({ index: 0, sourceIndex: 1 })).toBe(false);
    expect(isBoardNoopDrop({ index: 3, sourceIndex: 1 })).toBe(false);
    expect(isBoardNoopDrop({ index: 0, sourceIndex: -1 })).toBe(false);
  });

  it('resolves drop targets from cards, columns, and overrides', () => {
    const rows = [{ id: '1', stage: 'review' }, { id: '2' }];
    const args = {
      getId: (row: { id: string }) => row.id,
      groupBy: (row: { stage?: string }) => row.stage,
      rows,
    };

    expect(resolveBoardTarget({ ...args, overId: '1' })).toBe('review');
    expect(resolveBoardTarget({ ...args, overId: '2' })).toBe('');
    expect(resolveBoardTarget({ ...args, overId: 'done' })).toBe('done');
    expect(resolveBoardTarget({ ...args, groupOverrides: { '1': 'done' }, overId: '1' })).toBe(
      'done',
    );
    expect(resolveBoardTarget({ ...args, overId: null })).toBeNull();
  });

  it('resolves done:header to done, so a header drop lands in its column', () => {
    const args = { getId: (row: { id: string }) => row.id, groupBy: () => undefined, rows: [] };

    expect(boardHeaderId('done')).toBe('done:header');
    expect(resolveBoardTarget({ ...args, overId: 'done:header' })).toBe('done');
    expect(resolveBoardTarget({ ...args, overId: ':header' })).toBe('');
  });
});

describe('resolveBoardPlacement', () => {
  const base = {
    allowReorder: true,
    blocked: false,
    columnLength: 3,
    height: 80,
    key: 'done',
    sameColumn: false,
    sourceIndex: -1,
  };

  it('places index -1, the whole column, on a sorted board', () => {
    expect(resolveBoardPlacement({ ...base, allowReorder: false, index: 1 })).toEqual({
      height: 80,
      index: -1,
      key: 'done',
    });
  });

  it("refuses a sorted card's own column, so the drop is a cancel", () => {
    expect(
      resolveBoardPlacement({ ...base, allowReorder: false, sameColumn: true, sourceIndex: 1 }),
    ).toBeNull();
  });

  it('puts a header drop at the top, and the sorted board still takes the whole column', () => {
    expect(resolveBoardPlacement({ ...base, header: true, index: 2 })).toEqual({
      header: true,
      height: 80,
      index: 0,
      key: 'done',
    });
    expect(resolveBoardPlacement({ ...base, allowReorder: false, header: true })?.index).toBe(-1);
    expect(
      resolveBoardPlacement({ ...base, header: true, sameColumn: true, sourceIndex: 0 }),
    ).toBeNull();
    expect(
      resolveBoardPlacement({ ...base, header: true, sameColumn: true, sourceIndex: 2 })?.index,
    ).toBe(0);
  });

  it('keeps the positional slot on a manual board, and the end without a pointer index', () => {
    expect(resolveBoardPlacement({ ...base, index: 1 })?.index).toBe(1);
    expect(resolveBoardPlacement(base)?.index).toBe(3);
  });

  it('places nothing in a blocked column', () => {
    expect(resolveBoardPlacement({ ...base, blocked: true, index: 0 })).toBeNull();
  });
});

describe('hintSpot', () => {
  it('puts the sorted-board hint under the lifted card, so the card never covers it', () => {
    const translated = { bottom: 300, left: 400 };

    expect(hintSpot({ rect: { current: { translated } } } as never, { x: 450, y: 250 })).toEqual({
      x: 400,
      y: 308,
    });
  });

  it('falls back to just below the pointer', () => {
    expect(
      hintSpot({ rect: { current: { translated: null } } } as never, { x: 10, y: 10 }),
    ).toEqual({ x: 24, y: 28 });
  });
});

describe('boardPointer', () => {
  it('adds the drag delta to where a mouse or a touch started', () => {
    expect(
      boardPointer({
        activatorEvent: { clientX: 10, clientY: 20 } as never,
        delta: { x: 5, y: 7 },
      }),
    ).toEqual({ x: 15, y: 27 });
    expect(
      boardPointer({
        activatorEvent: { touches: [{ clientX: 1, clientY: 2 }] } as never,
        delta: { x: 1, y: 1 },
      }),
    ).toEqual({ x: 2, y: 3 });
    expect(boardPointer({ activatorEvent: {} as never, delta: { x: 0, y: 0 } })).toBeUndefined();
  });
});

describe('edgeScrollStep', () => {
  it('scrolls only inside the edge zones, faster nearer the edge', () => {
    const column = { end: 600, share: 0.15, start: 0 };

    expect(edgeScrollStep({ ...column, at: 300 })).toBe(0);
    expect(edgeScrollStep({ ...column, at: 599 })).toBeGreaterThan(
      edgeScrollStep({ ...column, at: 520 }),
    );
    expect(edgeScrollStep({ ...column, at: 520 })).toBeGreaterThan(0);
    expect(edgeScrollStep({ ...column, at: 2 })).toBeLessThan(0);
    expect(edgeScrollStep({ ...column, at: 700 })).toBe(0);
  });

  it('caps the zone at 100px and the speed at 12px a tick', () => {
    const board = { end: 1600, share: 0.12, start: 0 };

    expect(edgeScrollStep({ ...board, at: 1499 })).toBe(0);
    expect(edgeScrollStep({ ...board, at: 1501 })).toBe(1);
    expect(edgeScrollStep({ ...board, at: 1600 })).toBe(12);
    expect(edgeScrollStep({ ...board, at: 1600, share: 0 })).toBe(0);
  });
});

import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TimelineRow } from '../../../packages/ui/src/admin/views/Timeline/TimelineView.client.js';
import { useTimelineTray } from '../../../packages/ui/src/admin/views/Timeline/useTimelineTray.js';

const saveRecord = vi.fn();
const offer = vi.fn();
const record = vi.fn((change: unknown) => change);
let onDrop: ((drag: { id: string; title: string; x: number; y: number }) => void) | undefined;
let tray: {
  count?: number;
  hasMore: boolean;
  loading: boolean;
  loadMore: () => void;
  refresh: () => void;
  remove: (id: string) => void;
  rows: TimelineRow[];
};

vi.mock('@payloadcms/ui', () => ({
  useTranslation: () => ({ i18n: { language: 'en', t: (key: string) => key } }),
}));

vi.mock('../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js', () => ({
  toggleRecord: vi.fn(),
  useRecordPanel: () => ({ state: { mode: 'closed' } }),
  useRecordPanelEvents: () => undefined,
}));

vi.mock('../../../packages/ui/src/admin/views/records/recordLabels.js', () => ({
  useRecordLabels: () => () => ({ plural: 'Tasks', singular: 'Task' }),
}));

vi.mock('../../../packages/ui/src/admin/views/records/saveRecord.js', () => ({
  useSaveRecord: () => saveRecord,
}));

vi.mock('../../../packages/ui/src/admin/views/undo/useUndoableChange.js', () => ({
  useUndoableChange: () => ({ offer, record }),
}));

vi.mock('../../../packages/ui/src/admin/views/unscheduled/useUnscheduled.js', () => ({
  useUnscheduled: () => tray,
}));

vi.mock('../../../packages/ui/src/admin/views/unscheduled/useTrayDrag.js', () => ({
  useTrayDrag: (handlers: { onDrop: typeof onDrop }) => {
    onDrop = handlers.onDrop;

    return { clicked: () => false, drag: undefined, press: vi.fn() };
  },
}));

vi.mock('../../../packages/ui/src/admin/views/Timeline/BarHoverCard.js', () => ({
  BarField: () => null,
}));

const groups: Record<string, string | null> = { design: 'design', none: null, web: 'web' };

const row = (extra: Record<string, unknown> = {}): TimelineRow => ({
  id: 't1',
  status: 'web',
  title: 'Plan hiring',
  ...extra,
});

type Props = Parameters<typeof useTimelineTray>[0];

const base = (extra: Partial<Props> = {}): Props => ({
  apply: vi.fn(),
  bandData: (band: string) => (groups[band] ? { status: groups[band] } : {}),
  bands: [
    { key: 'web', label: 'Web' },
    { key: 'design', label: 'Design' },
  ],
  canGroup: true,
  canUpdate: true,
  collectionSlug: 'tasks',
  end: 'dueDate',
  filter: undefined,
  formatDate: (value: string) => value.slice(0, 10),
  getBand: (item) => String((item as Record<string, unknown>).status ?? 'none'),
  groupBy: 'status',
  normalizeRow: (doc) => ({ ...doc, id: String(doc.id) }),
  nothingDated: false,
  remember: vi.fn(),
  setRows: vi.fn(),
  start: 'startDate',
  titleOf: (item) => String((item as Record<string, unknown>).title),
  unscheduledShown: false,
  ...extra,
});

const WEEK = { end: '2026-12-13T12:00:00.000Z', start: '2026-12-09T12:00:00.000Z' };

async function dropOn(result: { current: ReturnType<typeof useTimelineTray> }, band: string) {
  act(() => result.current.onDropTarget({ band, range: WEEK }));

  await act(async () => {
    onDrop?.({ id: 't1', title: 'Plan hiring', x: 0, y: 0 });
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  saveRecord.mockReset();

  saveRecord.mockImplementation(({ id, patch }: { id: string; patch: object }) =>
    Promise.resolve({ id, ...patch, updatedAt: '2026-12-09T00:00:00.000Z' }),
  );

  offer.mockReset();
  record.mockClear();
  onDrop = undefined;

  tray = {
    count: 1,
    hasMore: false,
    loading: false,
    loadMore: vi.fn(),
    refresh: vi.fn(),
    remove: vi.fn(),
    rows: [row()],
  };
});

afterEach(() => vi.restoreAllMocks());

describe('timeline tray drop and undo', () => {
  it('a drop on the record’s own band saves exactly start and end; undo clears exactly those', async () => {
    const { result } = renderHook(() => useTimelineTray(base()));

    await dropOn(result, 'web');

    expect(saveRecord).toHaveBeenCalledTimes(1);
    expect(saveRecord.mock.calls[0][0].patch).toEqual({
      dueDate: WEEK.end,
      startDate: WEEK.start,
    });
    expect(record.mock.calls[0][0]).toMatchObject({
      before: { dueDate: null, startDate: null },
    });
    expect(Object.keys((record.mock.calls[0][0] as { before: object }).before).sort()).toEqual([
      'dueDate',
      'startDate',
    ]);
    expect(tray.remove).toHaveBeenCalledWith('t1');
  });

  it('a drop on another band also sets the group, and undo restores the old group value', async () => {
    const { result } = renderHook(() => useTimelineTray(base()));

    await dropOn(result, 'design');

    expect(saveRecord.mock.calls[0][0].patch).toEqual({
      dueDate: WEEK.end,
      startDate: WEEK.start,
      status: 'design',
    });
    expect(record.mock.calls[0][0]).toMatchObject({
      before: { dueDate: null, startDate: null, status: 'web' },
    });
  });

  it('without update access to the group field, a drop on another band leaves the group alone', async () => {
    const { result } = renderHook(() => useTimelineTray(base({ canGroup: false })));

    await dropOn(result, 'design');

    expect(saveRecord.mock.calls[0][0].patch).toEqual({
      dueDate: WEEK.end,
      startDate: WEEK.start,
    });
    expect((record.mock.calls[0][0] as { before: object }).before).not.toHaveProperty('status');
  });

  it('a view without an end saves only the start, and undo only clears the start', async () => {
    const { result } = renderHook(() => useTimelineTray(base({ end: undefined })));

    await dropOn(result, 'web');

    expect(saveRecord.mock.calls[0][0].patch).toEqual({ startDate: WEEK.start });
    expect((record.mock.calls[0][0] as { before: object }).before).toEqual({ startDate: null });
  });

  it('a drop on the "No value" band clears the group field', async () => {
    const resolved = [
      { key: 'web', value: 'web' },
      { key: 'design', value: 'design' },
      { key: '', value: null },
    ];

    const groupBy = 'status';
    const groupMany = false;
    const setPath = (path: string, value: unknown) => ({ [path]: value });
    const bandData = (band: string) => {
      const value = resolved?.find((group) => group.key === band)?.value;

      if (!groupBy || value === undefined || value === null) return {};

      return setPath(groupBy, groupMany ? [value] : value);
    };

    const { result } = renderHook(() =>
      useTimelineTray(
        base({
          bandData,
          bands: [
            { key: 'web', label: 'Web' },
            { key: 'design', label: 'Design' },
            { key: '', label: 'No status' },
          ],
          getBand: (item) => String((item as Record<string, unknown>).status ?? ''),
        }),
      ),
    );

    await dropOn(result, '');

    expect(saveRecord.mock.calls[0][0].patch).toEqual({
      dueDate: WEEK.end,
      startDate: WEEK.start,
      status: null,
    });
  });

  it('a drop on the "No value" band clears a hasMany group field to an empty list', async () => {
    const { result } = renderHook(() =>
      useTimelineTray(
        base({
          bands: [
            { key: 'web', label: 'Web' },
            { key: '', label: 'No status' },
          ],
          groupMany: true,
        }),
      ),
    );

    await dropOn(result, '');

    expect(saveRecord.mock.calls[0][0].patch).toEqual({
      dueDate: WEEK.end,
      startDate: WEEK.start,
      status: [],
    });
  });

  it('auto-opens once when nothing is dated, remembers it, and never again after closing', () => {
    const remember = vi.fn();
    const { rerender, result } = renderHook((props: Props) => useTimelineTray(props), {
      initialProps: base({ nothingDated: true, remember }),
    });

    expect(result.current.aside).toBeTruthy();
    expect(remember).toHaveBeenCalledTimes(1);
    expect(remember).toHaveBeenCalledWith({ unscheduledShown: true });

    const { unmount } = render(<>{result.current.aside}</>);
    act(() => screen.getByRole('button', { name: 'Close' }).click());
    unmount();

    tray = { ...tray, count: 2 };
    rerender(base({ nothingDated: true, remember }));

    expect(result.current.aside).toBeFalsy();
    expect(remember).toHaveBeenCalledTimes(1);
  });

  it('does not auto-open once shown before, or when the range has dated records', () => {
    const first = renderHook(() =>
      useTimelineTray(base({ nothingDated: true, unscheduledShown: true })),
    );

    expect(first.result.current.aside).toBeFalsy();

    const second = renderHook(() => useTimelineTray(base({ nothingDated: false })));

    expect(second.result.current.aside).toBeFalsy();
  });
});

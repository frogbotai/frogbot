import { act, render } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type TimelineBandControls,
  useBandControls,
} from '../../../../../packages/ui/src/admin/views/Timeline/bandControls';
import { TimelineViewClient } from '../../../../../packages/ui/src/admin/views/Timeline/TimelineView.client';

type TimelineProps = { bandWidth?: number; collapsed?: string[] };

const mocks = vi.hoisted(() => ({
  close: vi.fn(),
  create: vi.fn(),
  onCreate: undefined as (() => void) | undefined,
  panelMode: 'closed',
  rows: [] as Record<string, unknown>[],
  serverFunction: vi.fn(() => Promise.resolve(undefined)),
  timeZone: 'UTC',
  timeline: [] as { bandWidth?: number; collapsed?: string[] }[],
}));

vi.mock('@payloadcms/ui', async (original) => ({
  ...(await original<object>()),
  RelationshipProvider: ({ children }: { children: ReactNode }) => children,
  useConfig: () => ({
    config: { admin: { dateFormat: 'PP' }, routes: { api: '/api' } },
    getEntityConfig: () => ({ admin: { useAsTitle: 'title' }, fields: [], slug: 'tasks' }),
  }),
  useListQuery: () => ({ query: {} }),
  usePathname: () => '/admin/collections/tasks',
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  useServerFunctions: () => ({ serverFunction: mocks.serverFunction }),
  useTableColumns: () => ({ columns: [] }),
  useTranslation: () => ({ i18n: { language: 'en', t: (key: string) => key } }),
}));

vi.mock('@payloadcms/ui/shared', () => ({
  formatDocTitle: ({ data }: { data: { title?: string } }) => data.title ?? '',
}));

vi.mock('../../../../../packages/ui/src/timeline/Timeline.js', () => ({
  Timeline: (props: TimelineProps) => {
    mocks.timeline.push({ bandWidth: props.bandWidth, collapsed: props.collapsed });

    return null;
  },
}));

vi.mock('../../../../../packages/ui/src/calendar/useBrowserTimeZone.js', () => ({
  useBrowserTimeZone: () => mocks.timeZone,
}));

vi.mock('../../../../../packages/ui/src/admin/views/records/useRangeRecords.js', () => ({
  useRangeRecords: () => ({
    data: { rows: mocks.rows },
    isEmpty: false,
    setRows: vi.fn(),
    status: 'ready',
  }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/states/useViewStates.js', () => ({
  useViewStates: ({ onCreate }: { onCreate?: () => void }) => {
    mocks.onCreate = onCreate;

    return { loading: false, refreshing: false };
  },
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js', () => ({
  toggleRecord: vi.fn(),
  useRecordPanel: () => ({
    close: mocks.close,
    create: mocks.create,
    openId: undefined,
    state: { mode: mocks.panelMode },
  }),
  useRecordPanelEvents: vi.fn(),
}));

vi.mock('../../../../../packages/ui/src/admin/views/records/saveRecord.js', () => ({
  useSaveRecord: () => vi.fn(),
}));

vi.mock('../../../../../packages/ui/src/admin/views/records/recordLabels.js', () => ({
  useRecordLabels: () => () => ({ plural: 'Tasks', singular: 'Task' }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/undo/useUndoableChange.js', () => ({
  useUndoableChange: () => ({ offer: vi.fn(), record: vi.fn() }),
}));

const base: ComponentProps<typeof TimelineViewClient> = {
  canCreate: true,
  canGroup: true,
  canUpdate: true,
  collapsed: [],
  collectionSlug: 'tasks',
  date: '2026-06-14',
  dateOnly: {},
  groupBy: 'project',
  mode: 'week',
  modes: ['day', 'week', 'month'],
  noValueLabel: 'No project',
  start: 'start',
  startRequired: false,
  unscheduledShown: false,
  viewSlug: 'timeline',
  weekStartsOn: 0,
};

const lastTimeline = () => mocks.timeline.at(-1) ?? {};

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    addEventListener: () => undefined,
    matches: false,
    removeEventListener: () => undefined,
  }));

  mocks.close.mockClear();
  mocks.create.mockClear();
  mocks.panelMode = 'closed';
  mocks.onCreate = undefined;
  mocks.rows = [];
  mocks.timeZone = 'UTC';
  mocks.timeline = [];
  mocks.serverFunction.mockClear();
});

describe('timeline view band state', () => {
  it('follows new server props after Reset to default, without a full reload', () => {
    const view = render(
      <TimelineViewClient {...base} bandWidth={320} collapsed={['string:web', 'string:ops']} />,
    );

    expect(lastTimeline().collapsed).toEqual(['string:web', 'string:ops']);
    expect(lastTimeline().bandWidth).toBe(320);

    view.rerender(
      <TimelineViewClient {...base} bandWidth={undefined} collapsed={['string:done']} />,
    );

    expect(lastTimeline().collapsed).toEqual(['string:done']);
    expect(lastTimeline().bandWidth).toBeUndefined();
  });

  it('Collapse all keeps folds of bands not in the current range', async () => {
    mocks.rows = [{ id: '1', project: 'web', start: '2026-06-15T00:00:00.000Z', title: 'A' }];
    let menu: TimelineBandControls | undefined;

    function Menu() {
      menu = useBandControls('tasks:timeline');

      return null;
    }

    render(<TimelineViewClient {...base} collapsed={['string:archive']} />);
    render(<Menu />);
    await act(() => Promise.resolve(menu?.collapseAll()));

    expect(lastTimeline().collapsed).toEqual(
      expect.arrayContaining(['string:web', 'string:archive']),
    );

    const sent = mocks.serverFunction.mock.calls.at(-1) as unknown[] | undefined;

    expect(sent?.[0]).toMatchObject({
      args: { patch: { collapsed: expect.arrayContaining(['string:web', 'string:archive']) } },
    });
  });
});

describe('timeline view empty state', () => {
  it("New task opens a record dated on the shown range's centre day, so it lands on the timeline", () => {
    render(<TimelineViewClient {...base} end="due" groupBy={undefined} />);
    mocks.onCreate?.();

    expect(mocks.create).toHaveBeenCalledWith({
      due: '2026-07-12T12:00:00.000Z',
      start: '2026-07-12T12:00:00.000Z',
    });
  });

  it('New task saves a date-only field at 12:00 UTC and a date-time field at local noon', () => {
    mocks.timeZone = 'America/New_York';

    render(
      <TimelineViewClient {...base} dateOnly={{ start: true }} end="due" groupBy={undefined} />,
    );

    mocks.onCreate?.();

    expect(mocks.create).toHaveBeenCalledWith({
      due: '2026-07-12T16:00:00.000Z',
      start: '2026-07-12T12:00:00.000Z',
    });
  });

  it('New task opens a new record even while a create form is open', () => {
    mocks.panelMode = 'create';

    render(<TimelineViewClient {...base} groupBy={undefined} />);
    mocks.onCreate?.();

    expect(mocks.close).not.toHaveBeenCalled();
    expect(mocks.create).toHaveBeenCalledWith({ start: '2026-07-12T12:00:00.000Z' });
  });
});

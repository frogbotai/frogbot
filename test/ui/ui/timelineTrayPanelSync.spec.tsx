import { act, render, screen, waitFor } from '@testing-library/react';
import { useEffect, useRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useTimelineTray } from '../../../packages/ui/src/admin/views/Timeline/useTimelineTray.js';

type PanelEvent =
  | { doc: Record<string, unknown> & { id: string }; operation: 'update'; type: 'saved' }
  | { id: string; type: 'deleted' };

const listeners = new Set<(event: PanelEvent) => void>();
const subscribe = (listener: (event: PanelEvent) => void) => {
  listeners.add(listener);

  return () => void listeners.delete(listener);
};

let server: Record<string, unknown>[] = [];

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({
    config: { routes: { api: '/api' } },
    getEntityConfig: () => ({ admin: { useAsTitle: 'title' }, slug: 'tasks' }),
  }),
  useListQuery: () => ({ query: {} }),
  useTranslation: () => ({ i18n: { language: 'en', t: (key: string) => key } }),
}));

vi.mock('../../../packages/ui/src/admin/views/records/viewSearch.js', () => ({
  buildViewSearchWhere: () => Promise.resolve(undefined),
}));

vi.mock('../../../packages/ui/src/admin/views/records/findRecords.js', () => ({
  findRecords: () => {
    const docs = server.filter((doc) => doc.startDate == null && doc.dueDate == null);

    return Promise.resolve({ docs, hasNextPage: false, totalDocs: docs.length });
  },
}));

vi.mock('../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js', () => ({
  toggleRecord: vi.fn(),
  useRecordPanel: () => ({ state: { mode: 'closed' }, subscribe }),
  useRecordPanelEvents: (listener: (event: PanelEvent) => void) => {
    const ref = useRef(listener);
    ref.current = listener;
    useEffect(() => subscribe((event) => ref.current(event)), []);
  },
}));

vi.mock('../../../packages/ui/src/admin/views/records/recordLabels.js', () => ({
  useRecordLabels: () => () => ({ plural: 'Tasks', singular: 'Task' }),
}));

vi.mock('../../../packages/ui/src/admin/views/records/saveRecord.js', () => ({
  useSaveRecord: () => vi.fn(),
}));

vi.mock('../../../packages/ui/src/admin/views/undo/useUndoableChange.js', () => ({
  useUndoableChange: () => ({ offer: vi.fn(), record: vi.fn() }),
}));

vi.mock('../../../packages/ui/src/admin/views/unscheduled/useTrayDrag.js', () => ({
  useTrayDrag: () => ({ clicked: () => false, drag: undefined, press: vi.fn() }),
}));

vi.mock('../../../packages/ui/src/admin/views/Timeline/BarHoverCard.js', () => ({
  BarField: () => null,
}));

const props = (): Parameters<typeof useTimelineTray>[0] => ({
  apply: vi.fn(),
  bandData: () => ({}),
  canGroup: false,
  canUpdate: true,
  collectionSlug: 'tasks',
  end: 'dueDate',
  formatDate: (value: string) => value,
  getBand: () => '',
  normalizeRow: (doc) => ({ ...doc, id: String(doc.id) }),
  nothingDated: false,
  remember: vi.fn(),
  setRows: vi.fn(),
  start: 'startDate',
  titleOf: (item) => String((item as Record<string, unknown>).title),
  unscheduledShown: false,
});

function Probe() {
  const tray = useTimelineTray(props());

  return <div data-testid="actions">{tray.actions}</div>;
}

const buttonText = () => screen.getByTestId('actions').textContent;

beforeEach(() => {
  listeners.clear();

  server = [
    { id: 't1', title: 'Plan hiring' },
    { id: 't2', title: 'Write brief' },
  ];
});

describe('the tray follows records saved in the record panel', () => {
  it('a record dated in the record panel leaves the tray and the count drops', async () => {
    render(<Probe />);

    await waitFor(() => expect(buttonText()).toBe('Unscheduled (2)'));

    server = [{ ...server[0], startDate: '2026-12-09T12:00:00.000Z' }, server[1]];

    act(() => {
      for (const listener of listeners) {
        listener({
          doc: { id: 't1', startDate: '2026-12-09T12:00:00.000Z', title: 'Plan hiring' },
          operation: 'update',
          type: 'saved',
        });
      }
    });

    await waitFor(() => expect(buttonText()).toBe('Unscheduled (1)'), { timeout: 500 });
  });

  it('a record deleted in the record panel leaves the tray', async () => {
    render(<Probe />);

    await waitFor(() => expect(buttonText()).toBe('Unscheduled (2)'));

    server = [server[1]];

    act(() => {
      for (const listener of listeners) listener({ id: 't1', type: 'deleted' });
    });

    await waitFor(() => expect(buttonText()).toBe('Unscheduled (1)'), { timeout: 500 });
  });
});

import { act, render } from '@testing-library/react';
import type { ClientField, DefaultCellComponentProps } from 'payload';
import type { ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { DefaultCell, refresh } = vi.hoisted(() => ({
  DefaultCell: vi.fn(({ cellData }: { cellData?: ReactNode }) => <span>{cellData}</span>),
  refresh: vi.fn(),
}));

const tasks = { admin: { custom: { frogbot: { useAsDone: 'completed' } } }, slug: 'tasks' };

vi.mock('@payloadcms/ui', () => ({
  DefaultCell,
  useConfig: () => ({
    config: {
      admin: { custom: { frogbot: { dateFormatSet: false } }, dateFormat: 'MMMM do yyyy' },
    },
    getEntityConfig: () => tasks,
  }),
  useRouter: () => ({ refresh }),
  useTranslation: () => ({ i18n: { language: 'en-US' } }),
}));

const { RecordDateCell } =
  await import('../../../../../packages/ui/src/admin/fields/RecordDate/index.client.js');

const { DoneRecordsProvider } =
  await import('../../../../../packages/ui/src/admin/views/records/DoneRecords.client.js');

const { ViewerTimeClient } =
  await import('../../../../../packages/ui/src/admin/fields/ViewerTime/index.client.js');

const dueDate = { name: 'dueDate', type: 'date' } as ClientField;
const value = '2027-03-10T02:30:00.000Z';
const serverNow = Date.parse('2026-12-08T15:00:00.000Z');

const props = (cellData: unknown, rowData: Record<string, unknown> = {}) =>
  ({
    cellData,
    collectionSlug: 'tasks',
    field: dueDate,
    link: true,
    rowData: { id: 1, ...rowData },
  }) as DefaultCellComponentProps;

const originalTZ = process.env.TZ;

beforeEach(() => {
  vi.useFakeTimers({ now: serverNow, toFake: ['Date'] });
  document.cookie = 'frogbot-tz=; Max-Age=0; Path=/';
  refresh.mockClear();
  DefaultCell.mockClear();
});

afterEach(() => {
  process.env.TZ = originalTZ;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('RecordDateCell', () => {
  it('writes the date in a <time> inside the default cell, keeping its link', () => {
    process.env.TZ = 'UTC';

    const { container } = render(
      <ViewerTimeClient now={serverNow} timeZone="UTC">
        <RecordDateCell {...props(value)} />
      </ViewerTimeClient>,
    );

    const time = container.querySelector('time');

    expect(time?.textContent).toBe('Mar 10, 2027');
    expect(time?.getAttribute('datetime')).toBe(value);
    expect(DefaultCell.mock.calls.at(-1)?.[0]).toMatchObject({
      field: { name: 'dueDate', type: 'text' },
      link: true,
    });
  });

  it('marks a past date red on an open record only', () => {
    process.env.TZ = 'UTC';

    const draw = (completed: boolean) =>
      render(
        <ViewerTimeClient now={serverNow} timeZone="UTC">
          <RecordDateCell {...props('2026-12-01T12:00:00.000Z', { completed })} />
        </ViewerTimeClient>,
      ).container.querySelector('time')?.className;

    expect(draw(false)).toBe('fb-record-date fb-record-date--overdue');
    expect(draw(true)).toBe('fb-record-date');
  });

  it('leaves a past date plain on a row the list marked done, though the row leaves out the done field', () => {
    process.env.TZ = 'UTC';

    const { container } = render(
      <ViewerTimeClient now={serverNow} timeZone="UTC">
        <DoneRecordsProvider value={new Set(['1'])}>
          <RecordDateCell {...props('2026-12-01T12:00:00.000Z')} />
        </DoneRecordsProvider>
      </ViewerTimeClient>,
    );

    expect(container.querySelector('time')?.className).toBe('fb-record-date');
  });

  it('hides the time on a board card, as the due date does, and keeps it in the list', () => {
    process.env.TZ = 'UTC';

    const startsAt = {
      admin: { date: { pickerAppearance: 'dayAndTime' } },
      name: 'startsAt',
      type: 'date',
    } as ClientField;

    const cell = (viewType?: 'board') =>
      render(
        <ViewerTimeClient now={serverNow} timeZone="UTC">
          <RecordDateCell
            {...props('2026-12-20T15:30:00.000Z')}
            field={startsAt}
            viewType={viewType}
          />
        </ViewerTimeClient>,
      ).container.querySelector('time')?.textContent;

    expect(cell('board')).toBe('Dec 20');
    expect(cell()).toContain('3:30');
  });

  it('draws nothing for no date', () => {
    expect(
      render(
        <ViewerTimeClient now={serverNow} timeZone="UTC">
          <RecordDateCell {...props(null)} />
        </ViewerTimeClient>,
      ).container.innerHTML,
    ).toBe('');
  });

  it('hydrates the server zone’s text without an error, then shows the browser’s day and saves its zone', async () => {
    process.env.TZ = 'America/New_York';

    const tree = (
      <ViewerTimeClient now={serverNow} timeZone="UTC">
        <RecordDateCell {...props(value)} />
      </ViewerTimeClient>
    );

    const container = document.createElement('div');

    container.innerHTML = renderToString(tree);

    expect(container.textContent).toBe('Mar 10, 2027');

    const errors: unknown[] = [];

    vi.spyOn(console, 'error').mockImplementation((...args) => {
      errors.push(args);
    });

    const root = await act(() =>
      hydrateRoot(container, tree, { onRecoverableError: (error) => errors.push(error) }),
    );

    expect(errors).toEqual([]);
    expect(container.textContent).toBe('Mar 9, 2027');
    expect(document.cookie).toContain('frogbot-tz=America/New_York');
    expect(refresh).not.toHaveBeenCalled();

    act(() => root.unmount());
  });

  it('moves every date to the new zone within a minute when the browser changes zone', () => {
    vi.useFakeTimers({ now: serverNow });
    process.env.TZ = 'UTC';

    const { container } = render(<RecordDateCell {...props(value)} />);

    expect(container.textContent).toBe('Mar 10, 2027');

    process.env.TZ = 'America/New_York';
    act(() => void vi.advanceTimersByTime(60_000));

    expect(container.textContent).toBe('Mar 9, 2027');
  });

  it('reads the browser zone once for a whole list of dates', () => {
    process.env.TZ = 'UTC';

    const zone = vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions');
    const reads = (count: number) => {
      zone.mockClear();

      render(
        <>
          {Array.from({ length: count }, (_, id) => (
            <RecordDateCell key={id} {...props(value, { id })} />
          ))}
        </>,
      ).unmount();

      return zone.mock.calls.length;
    };

    expect(reads(50)).toBe(reads(1));
  });
});

import { render } from '@testing-library/react';
import type { ClientField, DefaultCellComponentProps } from 'payload';
import type { ReactNode } from 'react';
import { afterAll, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-08T15:00:00.000Z'));
});

afterAll(() => {
  vi.restoreAllMocks();
});

vi.mock('@payloadcms/ui', () => ({
  DefaultCell: ({ cellData }: { cellData?: ReactNode }) => <span>{cellData}</span>,
  useConfig: () => ({
    config: { admin: { custom: { frogbot: { dateFormatSet: false } } } },
    getEntityConfig: () => ({ admin: {}, slug: 'events' }),
  }),
  useRouter: () => ({ refresh: vi.fn() }),
  useTranslation: () => ({ i18n: { language: 'en-US' } }),
}));

const { RecordDateCell } =
  await import('../../../../../packages/ui/src/admin/fields/RecordDate/index.client.js');

const { ViewerTimeClient } =
  await import('../../../../../packages/ui/src/admin/fields/ViewerTime/index.client.js');

it("uses a grouped timezone field's saved zone, as Payload's DateCell does", () => {
  process.env.TZ = 'UTC';
  const value = '2026-12-20T20:00:00.000Z';
  const field = {
    accessor: 'schedule.startsAt',
    name: 'startsAt',
    timezone: true,
    type: 'date',
  } as ClientField;

  const { container } = render(
    <ViewerTimeClient now={Date.parse('2026-12-08T15:00:00.000Z')} timeZone="UTC">
      <RecordDateCell
        {...({
          cellData: value,
          collectionSlug: 'events',
          field,
          rowData: { id: 1, schedule: { startsAt: value, startsAt_tz: 'Asia/Tokyo' } },
        } satisfies DefaultCellComponentProps)}
      />
    </ViewerTimeClient>,
  );

  expect(container.querySelector('time')?.textContent).toBe('Dec 21');
});

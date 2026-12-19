import { render } from '@testing-library/react';
import type { WidgetServerProps } from 'payload';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ViewerTimeClient } from '../../../../../packages/ui/src/admin/fields/ViewerTime/index.client.js';
import { CollectionQueryWidget } from '../../../../../packages/ui/src/admin/widgets/CollectionQuery/index.js';

vi.mock('@payloadcms/ui', () => ({
  toast: { error: vi.fn() },
  useConfig: () => ({ config: { admin: {}, routes: { api: '/api' } } }),
  useRouter: () => ({ refresh: vi.fn() }),
  useTranslation: () => ({ i18n: { language: 'en-US' } }),
}));

vi.mock('@payloadcms/ui/rsc', () => ({ CollectionQueryWidget: () => <p>Payload widget</p> }));

const props = (config: Record<string, unknown>, doc: Record<string, unknown>, sortField: string) =>
  ({
    req: {
      i18n: { language: 'en-US', t: (k: string) => k },
      payload: {
        collections: { things: { config } },
        config: { routes: { admin: '/admin' } },
        find: vi.fn().mockResolvedValue({ docs: [doc] }),
      },
      user: { id: 1 },
    },
    widgetData: { relatedCollection: 'things', sortDirection: 'asc', sortField, title: 'Soon' },
  }) as unknown as WidgetServerProps<{ data?: Record<string, unknown> }>;

const withViewer = (node: ReactNode) => (
  <ViewerTimeClient now={Date.parse('2026-12-08T15:00:00.000Z')} timeZone="UTC">
    {node}
  </ViewerTimeClient>
);

const base = {
  admin: { useAsTitle: 'name' },
  custom: { frogbot: { collectionViews: [{ slug: 'list', type: 'list' }] } },
  labels: { plural: 'Things', singular: 'Thing' },
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.parse('2026-12-08T15:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

it("writes a timezone field in its saved zone, not the viewer's", async () => {
  process.env.TZ = 'UTC';
  const config = {
    ...base,
    flattenedFields: [
      { name: 'name', type: 'text' },
      { name: 'startsAt', type: 'date', timezone: true },
      { name: 'startsAt_tz', type: 'select', options: [] },
    ],
  };

  const doc = {
    id: 1,
    name: 'Tokyo launch',
    startsAt: '2026-12-20T20:00:00.000Z',
    startsAt_tz: 'Asia/Tokyo',
  };

  const { container } = render(
    withViewer(await CollectionQueryWidget(props(config, doc, 'startsAt'))),
  );

  expect(container.querySelector('time')?.textContent).toBe('Dec 21');
});

it('leaves a past date plain on a collection without useAsDone, as the list does', async () => {
  process.env.TZ = 'UTC';
  const config = {
    ...base,
    flattenedFields: [
      { name: 'name', type: 'text' },
      { name: 'closeDate', type: 'date' },
    ],
  };

  const { container } = render(
    withViewer(
      await CollectionQueryWidget(
        props(config, { closeDate: '2020-01-02T12:00:00.000Z', id: 1, name: 'Old' }, 'closeDate'),
      ),
    ),
  );

  expect(container.querySelector('time')?.className).toBe('fb-query-widget__date');
});

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { UsageReports } from '../../../../packages/plugins/plugin-ai-usage/src/client/UsageReports.js';

const preferences = vi.hoisted(() => ({
  getPreference: vi.fn<(key: string) => Promise<unknown>>(() => Promise.resolve(undefined)),
  setPreference: vi.fn(() => Promise.resolve()),
}));

vi.mock('@frogbotai/ui/admin', () => ({
  useConfig: () => ({
    config: { routes: { admin: '/admin', api: '/api' } },
  }),
  usePreferences: () => preferences,
  useTranslation: () => ({ i18n: { language: 'en' } }),
}));

const modelRows = [
  {
    key: 'small',
    label: 'Small',
    requestCount: 1,
    inputTokens: 1,
    outputTokens: 1,
    cachedInputTokens: 0,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
    totalTokens: 2,
    costUSD: 0.1,
  },
  {
    key: 'large',
    label: 'Large',
    requestCount: 2,
    inputTokens: 6,
    outputTokens: 4,
    cachedInputTokens: 0,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
    totalTokens: 10,
    costUSD: 0.5,
  },
];

describe('UsageReports', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    preferences.getPreference.mockReset().mockResolvedValue(undefined);
    preferences.setPreference.mockClear();
  });

  it('opens on the group, range and sort the person last picked, and saves each new pick', async () => {
    preferences.getPreference.mockResolvedValue({
      ascending: true,
      range: { days: 7 },
      groupBy: 'user',
      sortField: 'requestCount',
    });

    const fetch = vi.fn(() =>
      Promise.resolve(
        Response.json({
          groupBy: 'user',
          from: '2026-01-01T00:00:00.000Z',
          to: '2026-02-01T00:00:00.000Z',
          rows: modelRows,
          totals: { ...modelRows[1], requestCount: 3, totalTokens: 12, costUSD: 0.6 },
        }),
      ),
    );

    vi.stubGlobal('fetch', fetch);
    render(<UsageReports />);

    await waitFor(() => expect(screen.getByText('Large')).toBeTruthy());

    expect(preferences.getPreference).toHaveBeenCalledWith('frogbot:usage-reports');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('groupBy=user'), expect.any(Object));
    expect(screen.getByText('Last 7 days', { selector: 'p' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Requests ▲' })).toBeTruthy();
    expect(screen.getAllByRole('row')[1]?.textContent).toContain('Small');

    fireEvent.click(screen.getByRole('button', { name: 'Last 90 days' }));

    expect(preferences.setPreference).toHaveBeenLastCalledWith('frogbot:usage-reports', {
      ascending: true,
      groupBy: 'user',
      range: { days: 90 },
      sortField: 'requestCount',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-03-01' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-03-31' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    expect(preferences.setPreference).toHaveBeenLastCalledWith('frogbot:usage-reports', {
      ascending: true,
      groupBy: 'user',
      range: { from: '2026-03-01', to: '2026-03-31' },
      sortField: 'requestCount',
    });
  });

  it('loads the report again for a range picked twice, but not for a sort', async () => {
    const fetch = vi.fn(() =>
      Promise.resolve(
        Response.json({ groupBy: 'model', rows: modelRows, totals: { ...modelRows[1] } }),
      ),
    );

    vi.stubGlobal('fetch', fetch);
    render(<UsageReports />);

    await waitFor(() => expect(screen.getByText('Large')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Requests' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Requests ▼' })).toBeTruthy());

    expect(fetch).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Last 30 days' }));

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  });

  it('keeps a pick made before the saved ones arrive', async () => {
    let arrive: (saved: unknown) => void = () => {};

    preferences.getPreference.mockReturnValue(new Promise((resolve) => (arrive = resolve)));

    const fetch = vi.fn(() =>
      Promise.resolve(
        Response.json({ groupBy: 'user', rows: modelRows, totals: { ...modelRows[1] } }),
      ),
    );

    vi.stubGlobal('fetch', fetch);
    render(<UsageReports />);

    fireEvent.click(screen.getByRole('button', { name: 'Last 7 days' }));
    arrive({ range: { days: 90 } });

    await waitFor(() => expect(screen.getByText('Large')).toBeTruthy());

    expect(screen.getByText('Last 7 days', { selector: 'p' })).toBeTruthy();
  });

  it('loads the Firmware models/users and date range slice', async () => {
    const fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          groupBy: 'model',
          from: '2026-01-01T00:00:00.000Z',
          to: '2026-02-01T00:00:00.000Z',
          rows: modelRows,
          totals: {
            requestCount: 3,
            inputTokens: 7,
            outputTokens: 5,
            cachedInputTokens: 0,
            cacheWriteTokens: 0,
            reasoningTokens: 0,
            totalTokens: 12,
            costUSD: 0.6,
          },
        }),
        { status: 200 },
      ),
    );

    vi.stubGlobal('fetch', fetch);
    render(<UsageReports />);

    expect(screen.getByRole('heading', { name: 'Usage Analytics' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Last 7 days' })).toBeTruthy();

    await waitFor(() => expect(screen.getByText('Large')).toBeTruthy());

    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/usage/report?groupBy=model'),
      expect.any(Object),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Users' }));

    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('groupBy=user'),
        expect.any(Object),
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Custom' }));

    expect(screen.getByLabelText('From')).toBeTruthy();
    expect(screen.getByLabelText('To')).toBeTruthy();
  });

  it('shows sub-cent row costs and the totals in the shared cost format', async () => {
    const costRows = [
      { ...modelRows[0], costUSD: 0.0034 },
      { ...modelRows[1], costUSD: 0.5 },
    ];

    const fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          groupBy: 'model',
          from: '2026-01-01T00:00:00.000Z',
          to: '2026-02-01T00:00:00.000Z',
          rows: costRows,
          totals: {
            requestCount: 3,
            inputTokens: 7,
            outputTokens: 5,
            cachedInputTokens: 0,
            cacheWriteTokens: 0,
            reasoningTokens: 0,
            totalTokens: 12,
            costUSD: 0.5034,
          },
        }),
        { status: 200 },
      ),
    );

    vi.stubGlobal('fetch', fetch);

    const { container } = render(<UsageReports />);

    await waitFor(() => expect(screen.getByText('Large')).toBeTruthy());

    expect(screen.getByText('Small').closest('tr')?.textContent).toContain('$0.0034');
    expect(screen.getByText('Large').closest('tr')?.textContent).toContain('$0.50');
    expect(container.querySelector('.usage-reports__totals')?.textContent).toContain('$0.50 cost');
  });

  it('shows a zero cost total when there is no usage', async () => {
    const fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          groupBy: 'model',
          from: '2026-01-01T00:00:00.000Z',
          to: '2026-02-01T00:00:00.000Z',
          rows: [],
          totals: {
            requestCount: 0,
            inputTokens: 0,
            outputTokens: 0,
            cachedInputTokens: 0,
            cacheWriteTokens: 0,
            reasoningTokens: 0,
            totalTokens: 0,
            costUSD: 0,
          },
        }),
        { status: 200 },
      ),
    );

    vi.stubGlobal('fetch', fetch);

    const { container } = render(<UsageReports />);

    await waitFor(() => expect(screen.getByText('No usage in this date range.')).toBeTruthy());

    expect(container.querySelector('.usage-reports__totals')?.textContent).toContain('$0.00 cost');
  });
});

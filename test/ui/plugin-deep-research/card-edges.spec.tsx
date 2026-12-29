import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { DeepResearchCard } from '../../../packages/plugins/plugin-deep-research/src/client/DeepResearchCard.js';

vi.mock('@frogbotai/ui/admin', () => ({
  useConfig: () => ({ config: { serverURL: '', routes: { admin: '/admin', api: '/api' } } }),
}));

const started = {
  type: 'tool-deep_research',
  toolCallId: 'call-1',
  state: 'output-available',
  input: { question: 'Q', title: 'T' },
  output: { runId: '9', title: 'T', status: 'queued', filesCollection: 'files' },
} as never;

const json = (body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('keeps one poll going after Try again while a poll is in flight', async () => {
  let hang: ((r: Response) => void) | undefined;
  let holdNext = false;
  let gets = 0;
  let status = 'running';
  const running = { title: 'T', status, topics: ['frogs'], sources: 1 };

  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      status = url.endsWith('/cancel') ? 'cancelled' : 'queued';

      return json({ id: '9', status });
    }

    gets += 1;
    if (holdNext) {
      holdNext = false;

      return new Promise<Response>((resolve) => {
        hang = resolve;
      });
    }

    return json({ ...running, status });
  });

  vi.stubGlobal('fetch', fetchMock);

  render(<DeepResearchCard part={started} placement="panel" />);

  fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));
  fireEvent.click(screen.getByRole('button', { name: 'Stop and discard' }));
  await screen.findByRole('button', { name: 'Try again' });

  holdNext = true;
  await vi.advanceTimersByTimeAsync(3000);

  expect(hang).toBeDefined();

  fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
  fireEvent.click(screen.getByRole('button', { name: 'Stop and discard' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  await vi.advanceTimersByTimeAsync(10);
  hang?.(new Response(JSON.stringify(running), { status: 200 }));
  await vi.advanceTimersByTimeAsync(10);

  const before = gets;
  await vi.advanceTimersByTimeAsync(9000);

  expect(gets - before).toBeLessThanOrEqual(3);
});

it('offers Write report now only once the run has found sources', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => json({ title: 'T', status: 'queued', sources: 0 })),
  );

  render(<DeepResearchCard part={started} placement="panel" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));

  expect(screen.queryByRole('button', { name: 'Write report now' })).toBeNull();
});

it('renders its actions without a React key warning', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);

  vi.stubGlobal(
    'fetch',
    vi.fn(() => json({ title: 'T', status: 'running', topics: ['frogs'], sources: 1 })),
  );

  render(
    <>
      <DeepResearchCard openPanel={() => undefined} part={started} />
      <DeepResearchCard part={started} placement="panel" />
    </>,
  );

  await screen.findByRole('button', { name: 'Open T' });
  await screen.findByRole('button', { name: 'Stop' });
  const keyWarnings = errors.mock.calls.filter((call) => String(call[0]).includes('unique "key"'));
  errors.mockRestore();

  expect(keyWarnings).toHaveLength(0);
});

it('shows a stopped run in the panel as stopped, not starting', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => json({ title: 'T', status: 'cancelled', sources: 3 })),
  );

  render(<DeepResearchCard part={started} placement="panel" />);

  expect(await screen.findByText('Stopped. Nothing was kept.')).toBeTruthy();
  expect(screen.queryByText('Starting')).toBeNull();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
});

it('says what the running panel has found, with failed searches', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      json({ title: 'T', status: 'running', topics: ['frogs'], sources: 4, failedSearches: 1 }),
    ),
  );

  render(<DeepResearchCard part={started} placement="panel" />);

  expect(
    await screen.findByText('Researching: 4 sources found so far · 1 search failed'),
  ).toBeTruthy();
});

it('shows a refused start in full in the footer, not the cut subtitle', () => {
  const reason = 'You already have 2 research runs going. Wait for one to finish, then try again.';

  const { container } = render(
    <DeepResearchCard
      part={{ ...(started as object), state: 'output-error', errorText: reason } as never}
    />,
  );

  expect(screen.getByText(reason).className).toBe('fb-deep-research__detail');
  expect(container.querySelector('.fb-tool-card__subtitle')).toBeNull();
});

it('counts only the cited sources once the report is done, even none', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => json({ title: 'T', status: 'done', sources: 6, cited: [], markdown: '# T\n' })),
  );

  render(<DeepResearchCard part={started} />);

  expect(await screen.findByText('0 sources')).toBeTruthy();
});

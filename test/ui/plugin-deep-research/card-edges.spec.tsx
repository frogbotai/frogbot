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
  const running = { title: 'T', status: 'running', topics: ['frogs'], sources: 1 };

  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      return url.endsWith('/cancel')
        ? json({ id: '9', status: 'cancelled' })
        : json({ id: '9', status: 'queued' });
    }

    gets += 1;
    if (holdNext) {
      holdNext = false;

      return new Promise<Response>((resolve) => {
        hang = resolve;
      });
    }

    return json(running);
  });

  vi.stubGlobal('fetch', fetchMock);

  render(<DeepResearchCard part={started} />);
  await screen.findByText('Searching: frogs');

  fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
  fireEvent.click(screen.getByRole('button', { name: 'Stop and discard' }));
  await screen.findByRole('button', { name: 'Try again' });

  holdNext = true;
  await vi.advanceTimersByTimeAsync(3000);

  expect(hang).toBeDefined();

  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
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

  render(<DeepResearchCard part={started} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));

  expect(screen.queryByRole('button', { name: 'Write report now' })).toBeNull();
});

it('renders its actions without a React key warning', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);

  vi.stubGlobal(
    'fetch',
    vi.fn(() => json({ title: 'T', status: 'running', topics: ['frogs'], sources: 1 })),
  );

  render(<DeepResearchCard openPanel={() => undefined} part={started} />);
  await screen.findByRole('button', { name: 'Open' });
  const keyWarnings = errors.mock.calls.filter((call) => String(call[0]).includes('unique "key"'));
  errors.mockRestore();

  expect(keyWarnings).toHaveLength(0);
});

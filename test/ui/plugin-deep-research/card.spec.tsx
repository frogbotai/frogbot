import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepResearchCard } from '../../../packages/plugins/plugin-deep-research/src/client/DeepResearchCard.js';

vi.mock('@frogbotai/ui/admin', () => ({
  useConfig: () => ({ config: { serverURL: '', routes: { admin: '/admin', api: '/api' } } }),
}));

type Run = Record<string, unknown>;

const runs: Run[] = [];

function respond() {
  const run = runs.length > 1 ? runs.shift() : runs[0];

  return Promise.resolve(new Response(JSON.stringify(run ?? {}), { status: 200 }));
}

const fetchMock = vi.fn(respond);

function part(state: string, extra: Record<string, unknown> = {}) {
  return {
    type: 'tool-deep_research',
    toolCallId: 'call-1',
    state,
    input: { question: 'How far can frogs jump?', title: 'How far frogs jump' },
    ...extra,
  } as never;
}

const started = part('output-available', {
  output: { runId: '7', title: 'How far frogs jump', status: 'queued', filesCollection: 'files' },
});

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  runs.length = 0;
  fetchMock.mockReset();
  fetchMock.mockImplementation(respond);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('DeepResearchCard', () => {
  it('shows the title while the tool call is starting, without polling', () => {
    render(<DeepResearchCard part={part('input-available')} />);

    expect(screen.getByText('How far frogs jump')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows live progress, then the report beside the chat once the run is done', async () => {
    runs.push(
      {
        title: 'How far frogs jump',
        status: 'running',
        topics: ['frog jump distance records', 'frog leg muscles', 'tree frogs'],
        sources: 4,
      },
      {
        title: 'How far frogs jump',
        status: 'done',
        sources: 9,
        markdown: '# How far frogs jump\n\nFrogs jump about 20 times their length [1].',
        report: { id: 12 },
      },
    );

    render(<DeepResearchCard part={started} />);

    await screen.findByText(
      'Searching: frog jump distance records • frog leg muscles +1 more · 4 sources',
    );

    expect(fetchMock).toHaveBeenCalledWith('/api/deep-research-runs/7?depth=1', {
      credentials: 'include',
    });

    await vi.advanceTimersByTimeAsync(3000);
    await screen.findByText('Report ready · 9 sources');

    expect(screen.getByRole('link', { name: 'Open in Files' }).getAttribute('href')).toBe(
      '/admin/collections/files/12',
    );

    const calls = fetchMock.mock.calls.length;
    await vi.advanceTimersByTimeAsync(9000);

    expect(fetchMock.mock.calls.length).toBe(calls);
  });

  it('shows why a run failed', async () => {
    runs.push({
      title: 'Nothing',
      status: 'failed',
      error: 'The searches found nothing to learn from.',
    });

    render(<DeepResearchCard part={started} />);

    await waitFor(() =>
      expect(screen.getByText('The searches found nothing to learn from.')).toBeTruthy(),
    );
  });

  it('stops polling once the run is gone', async () => {
    fetchMock.mockImplementationOnce(() => Promise.resolve(new Response('{}', { status: 404 })));

    render(<DeepResearchCard part={started} />);

    await screen.findByText('This run is gone.');
    await vi.advanceTimersByTimeAsync(9000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stops polling when the viewer is signed out', async () => {
    fetchMock.mockImplementationOnce(() => Promise.resolve(new Response('{}', { status: 401 })));

    render(<DeepResearchCard part={started} />);

    await screen.findByText('Sign in again to see this run.');
    await vi.advanceTimersByTimeAsync(9000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('backs off after a server error instead of polling every 3 seconds', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(new Response('{}', { status: 500 })));

    render(<DeepResearchCard part={started} />);

    await screen.findByText('Error 500');
    await vi.advanceTimersByTimeAsync(5000);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(2000);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('stops a running run from its card', async () => {
    runs.push({ title: 'How far frogs jump', status: 'running', topics: ['frogs'], sources: 1 });

    render(<DeepResearchCard part={started} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));

    await screen.findByText('Stopped');

    expect(fetchMock).toHaveBeenCalledWith('/api/deep-research-runs/7/cancel', {
      method: 'POST',
      credentials: 'include',
    });
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  });

  it('opens the finished report beside the chat from its card', async () => {
    runs.push({ title: 'How far frogs jump', status: 'done', sources: 2, markdown: '# Frogs' });
    const openPanel = vi.fn();

    render(<DeepResearchCard part={started} openPanel={openPanel} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Open report' }));

    expect(openPanel).toHaveBeenCalledTimes(1);
  });

  it('shows the report in the side panel, with progress until it is written', async () => {
    runs.push(
      { title: 'How far frogs jump', status: 'running', topics: ['frogs'], sources: 1 },
      {
        title: 'How far frogs jump',
        status: 'done',
        sources: 2,
        markdown: '# How far frogs jump\n\nFrogs jump about 20 times their length.',
      },
    );

    render(<DeepResearchCard part={started} placement="panel" />);

    await screen.findByText('Searching: frogs · 1 source');
    await vi.advanceTimersByTimeAsync(3000);
    await screen.findByText('Frogs jump about 20 times their length.');

    expect(screen.queryByRole('status')).toBeNull();
  });

  it('saves a chat report to Files, then links to it', async () => {
    runs.push({ title: 'How far frogs jump', status: 'done', sources: 2, markdown: '# Frogs' });

    render(<DeepResearchCard part={started} />);

    const save = await screen.findByRole('button', { name: 'Save to Files' });

    fetchMock.mockImplementationOnce(() =>
      Promise.resolve(new Response(JSON.stringify({ report: 31, file: 'file:31' }))),
    );

    fireEvent.click(save);

    const link = await screen.findByRole('link', { name: 'Open in Files' });

    expect(link.getAttribute('href')).toBe('/admin/collections/files/31');
    expect(fetchMock).toHaveBeenLastCalledWith('/api/deep-research-runs/7/save', {
      method: 'POST',
      credentials: 'include',
    });
  });

  it('tells the person when Save to Files fails', async () => {
    runs.push({ title: 'How far frogs jump', status: 'done', sources: 2, markdown: '# Frogs' });

    render(<DeepResearchCard part={started} />);

    const save = await screen.findByRole('button', { name: 'Save to Files' });

    fetchMock.mockImplementationOnce(() => Promise.resolve(new Response('{}', { status: 403 })));
    fireEvent.click(save);

    expect(await screen.findByText('Could not save the report to Files (error 403).')).toBeTruthy();
  });

  it('shows a save from the side panel on the card too', async () => {
    runs.push({ title: 'How far frogs jump', status: 'done', sources: 2, markdown: '# Frogs' });

    const { container } = render(
      <>
        <DeepResearchCard part={started} openPanel={() => undefined} />
        <DeepResearchCard part={started} placement="panel" />
      </>,
    );

    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Save to Files' })).toHaveLength(2),
    );

    fetchMock.mockImplementationOnce(() =>
      Promise.resolve(new Response(JSON.stringify({ report: 31, file: 'file:31' }))),
    );

    fireEvent.click(container.querySelector('.fb-deep-research__panel button') as HTMLElement);

    await waitFor(() =>
      expect(screen.getAllByRole('link', { name: 'Open in Files' })).toHaveLength(2),
    );
  });
});

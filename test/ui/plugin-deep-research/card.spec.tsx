import { readFileSync } from 'node:fs';

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepResearchCard } from '../../../packages/plugins/plugin-deep-research/src/client/DeepResearchCard.js';

const adminRoute = vi.hoisted(() => ({ value: '/admin' }));

vi.mock('@frogbotai/ui/admin', () => ({
  useConfig: () => ({
    config: { serverURL: '', routes: { admin: adminRoute.value, api: '/api' } },
  }),
}));

const css = readFileSync(
  'packages/plugins/plugin-deep-research/src/client/DeepResearchCard.css',
  'utf8',
);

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
  adminRoute.value = '/admin';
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

    await screen.findByText('Searching: frog jump distance records • frog leg muscles +1 more');

    expect(screen.getByText('4 sources')).toBeTruthy();

    expect(fetchMock).toHaveBeenCalledWith('/api/deep-research-runs/7?depth=1', {
      credentials: 'include',
    });

    await vi.advanceTimersByTimeAsync(3000);
    await screen.findByText('9 sources');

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

    const { container } = render(<DeepResearchCard part={started} />);

    await screen.findByText("This run isn't available. You may be signed out, or it was deleted.");

    expect(container.querySelector('[data-status="error"]')).toBeTruthy();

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

    await screen.findByText('Reconnecting… (error 500)');
    await vi.advanceTimersByTimeAsync(5000);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(2000);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('has no Stop on the card, and stops a running run from its panel', async () => {
    runs.push(
      { title: 'How far frogs jump', status: 'running', topics: ['frogs'], sources: 1 },
      { id: '7', status: 'cancelled' },
      { title: 'How far frogs jump', status: 'cancelled', topics: [], sources: 1 },
    );

    const { container } = render(
      <>
        <DeepResearchCard part={started} />
        <DeepResearchCard part={started} placement="panel" />
      </>,
    );

    const card = container.querySelector<HTMLElement>('.fb-deep-research__card')!;

    await within(card).findByText('Searching: frogs');

    expect(within(card).queryByRole('button', { name: 'Stop' })).toBeNull();

    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stop and discard' }));

    await screen.findByText('Stopped:', { exact: false });

    expect(fetchMock).toHaveBeenCalledWith('/api/deep-research-runs/7/cancel', {
      method: 'POST',
      credentials: 'include',
    });
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  });

  it('opens the finished report beside the chat by clicking its card', async () => {
    runs.push({ title: 'How far frogs jump', status: 'done', sources: 2, markdown: '# Frogs' });
    const openPanel = vi.fn();

    render(<DeepResearchCard part={started} openPanel={openPanel} />);

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Open How far frogs jump',
        description: 'Done 2 sources',
      }),
    );

    expect(openPanel).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Open report' })).toBeNull();
  });

  it('opens a running run by keyboard, with its status read out and only the card to press', async () => {
    runs.push({ title: 'How far frogs jump', status: 'running', topics: ['frogs'], sources: 1 });
    const openPanel = vi.fn();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    const { container } = render(<DeepResearchCard part={started} openPanel={openPanel} />);

    const open = await screen.findByRole('button', {
      name: 'Open How far frogs jump',
      description: 'Running 1 source',
    });

    expect(screen.getAllByRole('button')).toEqual([open]);
    expect(container.querySelectorAll('.fb-glow-spinner')).toHaveLength(1);

    await user.tab();

    expect(document.activeElement).toBe(open);

    await user.keyboard('{Enter}');

    expect(openPanel).toHaveBeenCalledTimes(1);
  });

  it('has no open button while its run is already open in the panel', async () => {
    runs.push({ title: 'How far frogs jump', status: 'running', topics: ['frogs'], sources: 1 });

    render(<DeepResearchCard part={started} />);

    await screen.findByText('Searching: frogs');

    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each([
    ['failed', { status: 'failed', error: 'The searches found nothing to learn from.' }],
    ['stopped', { status: 'cancelled' }],
  ])('has no open button once its run has %s', async (_, run) => {
    runs.push({ title: 'How far frogs jump', ...run });

    const { container } = render(<DeepResearchCard part={started} openPanel={vi.fn()} />);

    await waitFor(() => expect(container.querySelector('[data-status="running"]')).toBeNull());

    expect(screen.queryByRole('button', { name: /^Open/ })).toBeNull();
  });

  it('has no open button once its run is gone', async () => {
    fetchMock.mockImplementationOnce(() => Promise.resolve(new Response('{}', { status: 404 })));

    render(<DeepResearchCard part={started} openPanel={vi.fn()} />);

    await screen.findByText("This run isn't available. You may be signed out, or it was deleted.");

    expect(screen.queryByRole('button', { name: /^Open/ })).toBeNull();
  });

  it('says a report was cut off, and still offers it', async () => {
    runs.push({
      title: 'How far frogs jump',
      status: 'done',
      sources: 2,
      markdown: '# Frogs',
      cutOff: true,
    });

    render(<DeepResearchCard part={started} openPanel={vi.fn()} />);

    expect(await screen.findByText('Report cut off')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open How far frogs jump' })).toBeTruthy();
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

    await screen.findByText('Researching: 1 source found so far');

    expect(screen.getByText('frogs')).toBeTruthy();

    await vi.advanceTimersByTimeAsync(3000);
    await screen.findByText('Frogs jump about 20 times their length.');

    expect(screen.queryByRole('status')).toBeNull();
  });

  it('saves a chat report to Files, then links to it', async () => {
    runs.push(
      { title: 'How far frogs jump', status: 'done', sources: 2, markdown: '# Frogs' },
      {
        title: 'How far frogs jump',
        status: 'done',
        sources: 2,
        markdown: '# Frogs',
        report: { id: 31 },
      },
    );

    render(<DeepResearchCard part={started} />);

    const save = await screen.findByRole('button', { name: 'Save to Files' });

    fetchMock.mockImplementationOnce(() =>
      Promise.resolve(new Response(JSON.stringify({ report: 31, file: 'file:31' }))),
    );

    fireEvent.click(save);

    const link = await screen.findByRole('link', { name: 'Open in Files' });

    expect(link.getAttribute('href')).toBe('/admin/collections/files/31');
    expect(fetchMock).toHaveBeenCalledWith('/api/deep-research-runs/7/save', {
      method: 'POST',
      credentials: 'include',
    });
  });

  it.each([
    ['/', '/collections/files/12'],
    ['/admin', '/admin/collections/files/12'],
    ['/admin/', '/admin/collections/files/12'],
  ])(
    'links Open in Files under the admin route %s without a protocol-relative //',
    async (route, href) => {
      adminRoute.value = route;

      runs.push({
        title: 'How far frogs jump',
        status: 'done',
        sources: 2,
        markdown: '# Frogs',
        report: { id: 12 },
      });

      render(
        <>
          <DeepResearchCard part={started} />
          <DeepResearchCard part={started} placement="panel" />
        </>,
      );

      await waitFor(() =>
        expect(screen.getAllByRole('link', { name: 'Open in Files' })).toHaveLength(2),
      );

      for (const link of screen.getAllByRole('link', { name: 'Open in Files' })) {
        expect(link.getAttribute('href')).toBe(href);
      }
    },
  );

  it('asks "Stop this research?" in the panel, with a rainbow spinner while it runs', async () => {
    runs.push({ title: 'How far frogs jump', status: 'running', topics: ['frogs'], sources: 1 });

    const { container } = render(<DeepResearchCard part={started} placement="panel" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));

    expect(screen.getByText('Stop this research?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Write report now' })).toBeTruthy();
    expect(container.querySelector('.fb-deep-research__status .fb-glow-spinner')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Keep researching' }));

    expect(screen.queryByText('Stop this research?')).toBeNull();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy();
  });

  it('styles the card with variables the theme defines', () => {
    const theme = readFileSync('packages/ui/src/theme.css', 'utf8');
    const used = [...css.matchAll(/var\((--[\w-]+)/g)].map(([, name]) => name);

    expect(used.filter((name) => !theme.includes(`${name}:`))).toEqual([]);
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
    runs.push(
      { title: 'How far frogs jump', status: 'done', sources: 2, markdown: '# Frogs' },
      {
        title: 'How far frogs jump',
        status: 'done',
        sources: 2,
        markdown: '# Frogs',
        report: { id: 31 },
      },
    );

    render(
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

    fireEvent.click(screen.getAllByRole('button', { name: 'Save to Files' })[1]);

    await waitFor(() =>
      expect(screen.getAllByRole('link', { name: 'Open in Files' })).toHaveLength(2),
    );
  });

  it('polls once for a card and its panel, and shows the queries and latest sources in the panel', async () => {
    runs.push({
      title: 'How far frogs jump',
      status: 'running',
      topics: ['frog jumps'],
      sources: 2,
      recent: [
        { url: 'https://www.frogs.example/a', title: 'Frog facts' },
        { url: 'https://leaps.example/b', title: 'Leap records' },
      ],
    });

    render(
      <>
        <DeepResearchCard part={started} openPanel={() => undefined} />
        <DeepResearchCard part={started} placement="panel" />
      </>,
    );

    await screen.findByRole('link', { name: 'Leap records' });

    expect(screen.getByText('frogs.example')).toBeTruthy();
    expect(screen.getAllByText('frog jumps').length).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shows a failed save in the side panel', async () => {
    runs.push({ title: 'How far frogs jump', status: 'done', sources: 2, markdown: '# Frogs' });

    render(<DeepResearchCard part={started} placement="panel" />);

    const save = await screen.findByRole('button', { name: 'Save to Files' });

    fetchMock.mockImplementationOnce(() => Promise.resolve(new Response('{}', { status: 403 })));
    fireEvent.click(save);

    expect(await screen.findByText('Could not save the report to Files (error 403).')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Download .md' }).getAttribute('download')).toBe(
      'How far frogs jump.md',
    );
  });

  it('writes the report early instead of stopping, when the person picks it', async () => {
    runs.push(
      { title: 'How far frogs jump', status: 'running', topics: ['frogs'], sources: 1 },
      { id: '7', status: 'running' },
      { title: 'How far frogs jump', status: 'running', topics: ['frogs'], finishNow: true },
    );

    render(<DeepResearchCard part={started} placement="panel" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));
    fireEvent.click(screen.getByRole('button', { name: 'Write report now' }));

    await screen.findByText('Wrapping up: writing the report from what it found.');

    expect(fetchMock).toHaveBeenCalledWith('/api/deep-research-runs/7/finish', {
      method: 'POST',
      credentials: 'include',
    });
  });

  it('tries a stopped run again and shows it as stopped, not denied', async () => {
    runs.push(
      { title: 'How far frogs jump', status: 'cancelled' },
      { id: '7', status: 'queued' },
      { title: 'How far frogs jump', status: 'running', topics: ['frogs again'], sources: 0 },
    );

    const { container } = render(<DeepResearchCard part={started} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(container.querySelector('[data-status="stopped"]')).toBeTruthy();

    await screen.findByText('Searching: frogs again');

    expect(fetchMock).toHaveBeenCalledWith('/api/deep-research-runs/7/retry', {
      method: 'POST',
      credentials: 'include',
    });
  });

  it('keeps Try again disabled until the card has read the run again', async () => {
    runs.push(
      { title: 'How far frogs jump', status: 'cancelled' },
      { id: '7', status: 'queued' },
      { title: 'How far frogs jump', status: 'running', topics: ['frogs again'], sources: 0 },
    );

    render(<DeepResearchCard part={started} />);

    const again = await screen.findByRole('button', { name: 'Try again' });
    let land = () => undefined as void;

    fetchMock.mockImplementationOnce(respond).mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => {
        land = resolve;
      });

      return respond();
    });

    fireEvent.click(again);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));

    expect(screen.getByRole('button', { name: 'Try again' })).toHaveProperty('disabled', true);

    land();
    await screen.findByText('Searching: frogs again');

    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('never asks for notification permission, and shows no notification when a run finishes', async () => {
    const shown: string[] = [];
    const requestPermission = vi.fn(() => Promise.resolve('granted'));

    vi.stubGlobal(
      'Notification',
      Object.assign(
        function Notification(title: string) {
          shown.push(title);
        },
        { permission: 'default', requestPermission },
      ),
    );

    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);

    runs.push(
      { title: 'How far frogs jump', status: 'running', topics: ['frogs'], sources: 1 },
      { title: 'How far frogs jump', status: 'done', sources: 1, markdown: '# Frogs' },
    );

    render(
      <>
        <DeepResearchCard part={started} openPanel={vi.fn()} />
        <DeepResearchCard part={started} placement="panel" />
      </>,
    );

    await screen.findByText('Searching: frogs');

    expect(screen.queryByRole('button', { name: /Notify/ })).toBeNull();

    await vi.advanceTimersByTimeAsync(3000);
    await screen.findByText('1 source');

    expect(requestPermission).not.toHaveBeenCalled();
    expect(shown).toEqual([]);

    hidden.mockRestore();
  });
});

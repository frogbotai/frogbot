import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ToolActionsContext } from '../../../../packages/ui/src/chat/tool-actions';
import { ToolPart } from '../../../../packages/ui/src/chat/tool-part';
import type { ToolPartValue, ToolRenderer } from '../../../../packages/ui/src/chat/tool-registry';
import {
  FetchPageToolRender,
  WebSearchToolRender,
} from '../../../../packages/ui/src/chat/web-tool-cards';

const call = (toolName: string, input: object, state: ToolPartValue['state'], extra: object = {}) =>
  ({ type: 'dynamic-tool', toolName, toolCallId: '1', state, input, ...extra }) as ToolPartValue;

const brave = {
  type: 'search',
  query: { original: 'tree frogs', show_strict_warning: false },
  web: {
    results: [
      {
        title: 'Tree frog',
        url: 'https://en.wikipedia.org/wiki/Tree_frog',
        description:
          'A <strong>tree frog</strong> spends most of its life in trees &amp; it&#x27;s green.',
        meta_url: { favicon: 'https://imgs.search.brave.com/wiki.png' },
      },
      { title: 'Frogs', url: 'https://www.frogs.example/a' },
    ],
  },
};

const exa = [
  {
    url: 'https://exa.example/frogs',
    title: null,
    text: 'All about frogs.',
    favicon: 'https://exa.example/icon.png',
  },
  { url: 'https://other.example/', title: 'Other', favicon: null },
];

function open(name: RegExp) {
  fireEvent.click(screen.getByRole('button', { name }));
}

const rows = (container: HTMLElement) =>
  [...container.querySelectorAll('.fb-link-list__item')].map((row) => ({
    title: row.querySelector('.fb-link-list__title')?.textContent,
    host: row.querySelector('.fb-link-list__host')?.textContent,
    snippet: row.querySelector('.fb-link-list__snippet')?.textContent,
    favicon: row.querySelector('img')?.getAttribute('src'),
  }));

describe('WebSearchToolRender', () => {
  const search = (state: ToolPartValue['state'], extra?: object) =>
    render(
      <WebSearchToolRender
        part={call('search', { query: 'tree frogs', count: 10 }, state, extra)}
      />,
    );

  it('shows the query with a spinner and no list while running', () => {
    const { container } = search('input-available');

    expect(screen.getByLabelText('Running')).toBeTruthy();
    expect(container.querySelector('.fb-tool-card__title')?.textContent).toBe('Searching the web');
    expect(container.querySelector('.fb-tool-card__subtitle')?.textContent).toBe('tree frogs');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it("starts closed, then lists Brave's results with their own icons", () => {
    const { container } = search('output-available', { output: brave });

    expect(container.querySelector('.fb-tool-card__title')?.textContent).toBe('Searched the web');
    expect(container.querySelector('.fb-tool-card__subtitle')?.textContent).toBe(
      'tree frogs · 2 results',
    );
    expect(container.querySelector('.fb-link-list')).toBeNull();
    expect(container.textContent).not.toContain('show_strict_warning');

    open(/Searched the web/);

    expect(rows(container)).toEqual([
      {
        title: 'Tree frog',
        host: 'en.wikipedia.org',
        snippet: "A tree frog spends most of its life in trees & it's green.",
        favicon: 'https://imgs.search.brave.com/wiki.png',
      },
      { title: 'Frogs', host: 'frogs.example', snippet: undefined, favicon: undefined },
    ]);
  });

  it("lists Exa's results, using the url when a title is null", () => {
    const { container } = search('output-available', { output: exa });

    expect(container.querySelector('.fb-tool-card__subtitle')?.textContent).toBe(
      'tree frogs · 2 results',
    );

    open(/Searched the web/);

    expect(rows(container)).toEqual([
      {
        title: 'https://exa.example/frogs',
        host: 'exa.example',
        snippet: 'All about frogs.',
        favicon: 'https://exa.example/icon.png',
      },
      { title: 'Other', host: 'other.example', snippet: undefined, favicon: undefined },
    ]);
  });

  it('says so when a search finds nothing', () => {
    const { container } = search('output-available', { output: { web: { results: [] } } });

    expect(container.querySelector('.fb-tool-card__subtitle')?.textContent).toBe(
      'tree frogs · 0 results',
    );

    open(/Searched the web/);

    expect(screen.getByText('No results.')).toBeTruthy();
    expect(container.querySelector('.fb-link-list')).toBeNull();
  });

  it('shows the error text on a failed search, not an empty list', () => {
    const { container } = search('output-error', { errorText: 'Brave returned 429' });

    expect(container.querySelector('.fb-tool-card')?.getAttribute('data-status')).toBe('error');
    expect(container.querySelector('.fb-tool-card__title')?.textContent).toBe(
      'Failed: Search the web',
    );

    open(/Search the web/);

    expect(screen.getByText('Brave returned 429')).toBeTruthy();
    expect(screen.queryByText('No results.')).toBeNull();
  });

  it('shows the reason on a denied search', () => {
    search('output-denied', { approval: { id: 'a', approved: false, reason: 'Not now' } });

    open(/Denied: Search the web/);

    expect(screen.getByText('Not now')).toBeTruthy();
  });

  it('keeps the approve and deny buttons for a call waiting on a person', () => {
    const answerApproval = vi.fn().mockResolvedValue(undefined);

    render(
      <ToolActionsContext
        value={{ addToolOutput: vi.fn(), answerApproval, pendingToolCallIds: new Set() }}
      >
        <ToolPart
          part={call('search', { query: 'tree frogs' }, 'approval-requested', {
            approval: { id: 'a' },
          })}
          renderers={[{ kind: 'search', render: WebSearchToolRender }]}
        />
      </ToolActionsContext>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    expect(answerApproval).toHaveBeenCalledWith('1', { approved: true });
  });

  it("gives way to an app's own renderer for the slug", () => {
    const own: ToolRenderer = { kind: 'search', render: () => <p>App card</p> };

    render(
      <ToolPart
        part={call('search', { query: 'tree frogs' }, 'output-available', { output: brave })}
        renderers={[own, { kind: 'search', render: WebSearchToolRender }]}
      />,
    );

    expect(screen.getByText('App card')).toBeTruthy();
    expect(screen.queryByText('Searched the web')).toBeNull();
  });
});

describe('FetchPageToolRender', () => {
  const url = 'https://www.example.com/frogs';
  const fetchPage = (state: ToolPartValue['state'], extra?: object) =>
    render(<FetchPageToolRender part={call('http_fetchPage', { url }, state, extra)} />);

  it('shows the host it is reading while running, with no body', () => {
    const { container } = fetchPage('input-available');

    expect(screen.getByLabelText('Running')).toBeTruthy();
    expect(container.querySelector('.fb-tool-card__title')?.textContent).toBe(
      'Reading example.com',
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it("shows the page's title and host, then opens to the page with its icon and opening text", () => {
    const content = `# Frogs\n\n${'Frogs jump. '.repeat(40)}`;
    const { container } = fetchPage('output-available', {
      output: {
        url,
        status: 200,
        contentType: 'text/html',
        content,
        title: 'All about frogs',
        favicon: 'https://www.example.com/icon.svg',
      },
    });

    expect(container.querySelector('.fb-tool-card__title')?.textContent).toBe('All about frogs');
    expect(container.querySelector('.fb-tool-card__subtitle')?.textContent).toBe('example.com');

    open(/All about frogs/);

    const [row] = rows(container);

    expect(row).toMatchObject({
      title: 'All about frogs',
      host: 'example.com',
      favicon: 'https://www.example.com/icon.svg',
    });
    expect(row.snippet?.startsWith('# Frogs Frogs jump.')).toBe(true);
    expect(row.snippet?.endsWith('…')).toBe(true);
    expect(row.snippet?.length).toBeLessThanOrEqual(301);
  });

  it('names the host when the page has no title', () => {
    const { container } = fetchPage('output-available', {
      output: { url, status: 200, contentType: 'text/plain', content: '' },
    });

    expect(container.querySelector('.fb-tool-card__title')?.textContent).toBe('Read example.com');
    expect(container.querySelector('.fb-tool-card__subtitle')).toBeNull();

    open(/Read example.com/);

    expect(rows(container)).toEqual([
      { title: undefined, host: 'example.com', snippet: undefined, favicon: undefined },
    ]);
  });

  it('shows the error text on a failed read', () => {
    const { container } = fetchPage('output-error', {
      errorText: `Fetching ${url} failed with 404 Not Found`,
    });

    expect(container.querySelector('.fb-tool-card__title')?.textContent).toBe(
      'Failed: Read example.com',
    );

    open(/Read example.com/);

    expect(screen.getByText(`Fetching ${url} failed with 404 Not Found`)).toBeTruthy();
    expect(container.querySelector('.fb-link-list')).toBeNull();
  });
});

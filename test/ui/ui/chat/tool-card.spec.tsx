import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ChatProvider } from '../../../../packages/ui/src/chat/provider';
import { ToolActionsContext } from '../../../../packages/ui/src/chat/tool-actions';
import { ToolCard, toolCard, toolCardStatus } from '../../../../packages/ui/src/chat/tool-card';
import type { ToolPartValue } from '../../../../packages/ui/src/chat/tool-registry';

const adapter = { loadManifest: () => new Promise(() => undefined) } as never;

const part = (state: ToolPartValue['state'], extra: object = {}) =>
  ({
    type: 'dynamic-tool',
    toolName: 'web_search',
    toolCallId: '1',
    state,
    input: { query: 'tree frogs' },
    ...extra,
  }) as ToolPartValue;

const search = toolCard('web_search', (call) => ({
  icon: 'web',
  title: `“${(call.input as { query: string }).query}”`,
  subtitle: call.state === 'output-available' ? '2 results' : undefined,
  links:
    call.state === 'output-available'
      ? [
          { url: 'https://www.frogs.example/a', title: 'Frogs' },
          { url: 'https://amphibians.example/b', title: 'Tree frogs', snippet: 'Care guide' },
        ]
      : undefined,
}));

function renderCall(state: ToolPartValue['state'], extra?: object) {
  const Render = search.render;

  return render(<Render part={part(state, extra)} />);
}

describe('toolCard', () => {
  it('shows one glow spinner and no status icon while running', () => {
    const { container } = renderCall('input-available');
    const spinner = screen.getByRole('img', { name: 'Running' });

    expect(spinner.classList.contains('fb-glow-spinner')).toBe(true);
    expect(spinner.querySelector('.fb-glow-spinner__ring')).toBeTruthy();
    expect(container.querySelectorAll('.fb-glow-spinner')).toHaveLength(1);
    expect(container.querySelector('.fb-tool-card__icon svg')).toBeNull();
    expect(container.querySelector('.fb-tool-card')?.getAttribute('data-status')).toBe('running');
    expect(container.querySelector('.lucide-web-icon')).toBeNull();
    expect(container.querySelector('.fb-tool-card__chevron')).toBeNull();
  });

  it.each(['awaiting', 'done', 'error', 'denied', 'stopped'] as const)(
    'shows no glow spinner when %s',
    (status) => {
      const { container } = render(<ToolCard icon="web" status={status} title="web_search" />);

      expect(container.querySelector('.fb-glow-spinner')).toBeNull();
      expect(screen.queryByLabelText('Running')).toBeNull();
      expect(container.querySelector('.fb-tool-card__icon .lucide-web-icon')).toBeTruthy();
    },
  );

  it('shows a waiting approval in the awaiting colour with an always-visible footer', () => {
    const { container } = render(
      <ToolCard icon="wrench" status="awaiting" title="close_ticket" footer={<p>Approve?</p>}>
        Body
      </ToolCard>,
    );

    expect(container.querySelector('.fb-tool-card')?.getAttribute('data-status')).toBe('awaiting');
    expect(container.querySelector('.fb-tool-card__icon--awaiting')).toBeTruthy();
    expect(container.querySelector('.fb-tool-card__footer')?.textContent).toBe('Approve?');
    expect(screen.queryByText('Body')).toBeNull();
    expect(screen.queryByLabelText('Running')).toBeNull();
  });

  it('maps an approval request to awaiting unless it was automatic', () => {
    expect(toolCardStatus(part('approval-requested', { approval: { id: 'a' } }))).toBe('awaiting');
    expect(
      toolCardStatus(part('approval-requested', { approval: { id: 'a', isAutomatic: true } })),
    ).toBe('running');
  });

  it('maps a call a stop cut off to stopped, live and once settled, and other errors to error', () => {
    expect(toolCardStatus(part('input-available'), true)).toBe('stopped');
    expect(
      toolCardStatus(
        part('output-error', {
          errorText: 'Interrupted before the tool call completed.',
          toolMetadata: { interrupted: true },
        }),
      ),
    ).toBe('stopped');
    expect(toolCardStatus(part('output-error', { errorText: 'Boom' }), true)).toBe('error');
  });

  it("shows the tool's icon in the done colour with its title and subtitle", () => {
    const { container } = renderCall('output-available', { output: {} });

    expect(container.querySelector('.fb-tool-card__icon--done .lucide-web-icon')).toBeTruthy();
    expect(container.querySelector('.fb-tool-card__title')?.textContent).toBe('“tree frogs”');
    expect(container.querySelector('.fb-tool-card__subtitle')?.textContent).toBe('2 results');
    expect(screen.queryByLabelText('Running')).toBeNull();
  });

  it('prefixes failed and denied calls and colours their icon', () => {
    const { container, rerender } = renderCall('output-error', { errorText: 'Rate limited' });

    expect(container.querySelector('.fb-tool-card__icon--error .lucide-web-icon')).toBeTruthy();
    expect(container.querySelector('.fb-tool-card__title')?.textContent).toBe(
      'Failed: “tree frogs”',
    );

    const Render = search.render;

    rerender(<Render part={part('output-denied')} />);

    expect(container.querySelector('.fb-tool-card__icon--denied')).toBeTruthy();
    expect(container.querySelector('.fb-tool-card__title')?.textContent).toBe(
      'Denied: “tree frogs”',
    );
  });

  it('starts closed and opens to its links', () => {
    const { container } = renderCall('output-available', { output: {} });
    const trigger = screen.getByRole('button', { name: /tree frogs/ });

    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('.fb-link-list')).toBeNull();

    fireEvent.click(trigger);

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(
      [...container.querySelectorAll('.fb-link-list__host')].map((host) => host.textContent),
    ).toEqual(['frogs.example', 'amphibians.example']);
    expect(screen.getByText('Care guide')).toBeTruthy();
  });
});

describe('ToolCard', () => {
  it('has no button or chevron without a body', () => {
    const { container } = render(<ToolCard icon="cursor" status="done" title="Clicked Submit" />);

    expect(screen.queryByRole('button')).toBeNull();
    expect(container.querySelector('.fb-tool-card__chevron')).toBeNull();
    expect(container.querySelector('.fb-tool-card__subtitle')).toBeNull();
  });

  it('opens its body from the header', () => {
    render(
      <ToolCard icon="cursor" status="done" title="Clicked Submit">
        <p>Details</p>
      </ToolCard>,
    );

    expect(screen.queryByText('Details')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Clicked Submit/ }));

    expect(screen.getByText('Details')).toBeTruthy();
  });

  it('gives the summary its own text direction', () => {
    const { container } = render(
      <ToolCard icon="image" status="done" title="Generate image" subtitle="צפרדע עצים ירוקה" />,
    );

    expect(container.querySelector('.fb-tool-card__subtitle')?.getAttribute('dir')).toBe('auto');
  });

  it('renders inside a provider like any other part', () => {
    render(
      <ChatProvider adapter={adapter}>
        <ToolCard icon="keyboard" status="running" title="Pressing Enter" />
      </ChatProvider>,
    );

    expect(screen.getByText('Pressing Enter')).toBeTruthy();
  });
});

describe('live tool output', () => {
  const live = new Map([['1', 'line 1\nline 2\n']]);

  function renderLive(state: ToolPartValue['state']) {
    const Render = search.render;

    return render(
      <ToolActionsContext
        value={{ addToolOutput: async () => {}, pendingToolCallIds: new Set(), liveOutput: live }}
      >
        <Render part={part(state, state === 'output-available' ? { output: [] } : {})} />
      </ToolActionsContext>,
    );
  }

  it('shows what the call has sent while it runs', () => {
    renderLive('input-available');

    expect(screen.getByRole('log', { name: 'Live output' }).textContent).toBe('line 1\nline 2\n');
  });

  it('follows new output only while the reader is at the end', () => {
    const card = (liveOutput: string) => (
      <ToolCard icon="wrench" status="running" title="run_build" liveOutput={liveOutput} />
    );

    const { rerender } = render(card('1'));
    const log = screen.getByRole('log', { name: 'Live output' });
    let height = 500;

    Object.defineProperties(log, {
      clientHeight: { get: () => 100 },
      scrollHeight: { get: () => height },
    });

    rerender(card('1\n2'));

    expect(log.scrollTop).toBe(500);

    fireEvent.scroll(log, { target: { scrollTop: 120 } });
    height = 600;
    rerender(card('1\n2\n3'));

    expect(log.scrollTop).toBe(120);

    fireEvent.scroll(log, { target: { scrollTop: 500 } });
    height = 700;
    rerender(card('1\n2\n3\n4'));

    expect(log.scrollTop).toBe(700);
  });

  it('hides the live output once the call finishes', () => {
    renderLive('output-available');

    expect(screen.queryByRole('log', { name: 'Live output' })).toBeNull();
  });

  it('shows nothing for a running call that sent no output', () => {
    render(<ToolCard icon="wrench" status="running" title="run_build" liveOutput="" />);

    expect(screen.queryByRole('log', { name: 'Live output' })).toBeNull();
  });
});

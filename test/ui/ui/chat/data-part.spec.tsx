import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { ChatPlatformAdapter } from '../../../../packages/ui/src/chat/adapter';
import type { DataRenderer } from '../../../../packages/ui/src/chat/data-part';
import { isFlagPart, renderFlagPart } from '../../../../packages/ui/src/chat/flag-parts';
import { MessagePart, type MessagePartValue } from '../../../../packages/ui/src/chat/message-part';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';
import { CompactionPart } from '../../../../packages/ui/src/exports/chat';

const adapter = {
  loadManifest: () => new Promise(() => undefined),
} as unknown as ChatPlatformAdapter;

function renderWith(dataRenderers: readonly DataRenderer[], part: MessagePartValue) {
  return render(
    <ChatProvider adapter={adapter} dataRenderers={dataRenderers}>
      <MessagePart part={part} renderData={isFlagPart(part) ? renderFlagPart : undefined} />
    </ChatProvider>,
  );
}

function compaction(data: unknown): MessagePartValue {
  return { type: 'data-compaction', data };
}

describe('data and boundary parts', () => {
  it('renders data by default or through a consumer renderer', () => {
    const part = { type: 'data-weather' as const, data: { temperature: 72 } };
    const { rerender } = render(<MessagePart part={part} />);

    expect(screen.getByText(/"temperature": 72/).className).toBe('fb-data-part');

    rerender(
      <MessagePart
        part={part}
        renderData={({ data }) => (
          <span>{String((data as { temperature: number }).temperature)} degrees</span>
        )}
      />,
    );

    expect(screen.getByText('72 degrees')).toBeTruthy();
  });

  it('shows text data as it is, without quotes', () => {
    render(<MessagePart part={{ type: 'data-note', data: 'Sunny, 72 degrees' }} />);

    expect(screen.getByText('Sunny, 72 degrees').className).toBe('fb-data-part');
  });

  it('does not render step boundaries', () => {
    const { container } = render(<MessagePart part={{ type: 'step-start' }} />);

    expect(container.innerHTML).toBe('');
  });

  it('renders a data part through the first registered renderer of its kind', () => {
    renderWith(
      [
        { kind: 'compaction', render: () => <span>First compaction</span> },
        { kind: 'compaction', render: () => <span>Second compaction</span> },
      ],
      compaction({ status: 'running', reason: 'auto' }),
    );

    expect(screen.getByText('First compaction')).toBeTruthy();
    expect(screen.queryByText('Second compaction')).toBeNull();
  });

  it('keeps flag parts and unmatched parts unchanged', () => {
    const renderers = [{ kind: 'paste', render: () => <span>Registered</span> }];
    const { container } = renderWith(renderers, {
      type: 'data-paste',
      data: { text: 'Pasted', filename: 'pasted-1.txt' },
    });

    expect(screen.queryByText('Registered')).toBeNull();
    expect(container.querySelector('.fb-data-part')).toBeNull();

    renderWith(renderers, { type: 'data-weather', data: { temperature: 72 } });

    expect(screen.getByText(/"temperature": 72/).className).toBe('fb-data-part');
  });
});

describe('CompactionPart', () => {
  const registered = [{ kind: 'compaction', render: CompactionPart }];

  it('keeps the summary and usage inside one keyboard-accessible divider', async () => {
    const user = userEvent.setup();
    const { container } = renderWith(
      registered,
      compaction({
        status: 'completed',
        reason: 'auto',
        summary: 'The user is **deploying** to staging.',
        tokens: { input: 12_000, output: 1_200 },
      }),
    );

    const toggle = screen.getByRole('button', { name: 'Chat compacted', expanded: false });

    expect(container.querySelectorAll('.fb-separator-text__label')).toHaveLength(1);
    expect(screen.queryByText('Compaction started')).toBeNull();
    expect(screen.queryByText('deploying')).toBeNull();
    expect(screen.queryByText('12K in · 1.2K out')).toBeNull();

    await user.tab();

    expect(document.activeElement).toBe(toggle);

    await user.keyboard('{Enter}');

    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('deploying').tagName).toBe('STRONG');
    expect(screen.getByText('12K in · 1.2K out')).toBeTruthy();

    await user.keyboard(' ');

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('deploying')).toBeNull();
  });

  it('opens a manual summary without showing zero token usage', async () => {
    const user = userEvent.setup();
    const { container } = renderWith(
      registered,
      compaction({
        status: 'completed',
        reason: 'manual',
        summary: 'Done',
        tokens: { input: 0, output: 0 },
      }),
    );

    await user.click(screen.getByRole('button', { name: 'Chat compacted', expanded: false }));

    expect(screen.getByText('Done')).toBeTruthy();
    expect(container.textContent).not.toContain(' in · ');
  });

  it('renders a static divider when there is nothing to expand', () => {
    renderWith(registered, compaction({ status: 'completed', reason: 'auto', summary: '  ' }));

    expect(screen.getByText('Chat compacted')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows Compacting… without usage or a closing divider while running', () => {
    const { container } = renderWith(
      registered,
      compaction({
        status: 'running',
        reason: 'auto',
        summary: 'Partial',
        tokens: { input: 5, output: 5 },
      }),
    );

    expect(screen.getByRole('status').textContent).toBe('Compacting…');
    expect(container.querySelector('.fb-glow-spinner')).toBeTruthy();
    expect(screen.queryByText('Partial')).toBeNull();
    expect(container.querySelectorAll('.fb-separator-text__label')).toHaveLength(1);
    expect(container.textContent).not.toContain(' in · ');
  });

  it('shows Compaction failed and the error', () => {
    renderWith(
      registered,
      compaction({ status: 'failed', reason: 'auto', error: 'The model timed out.' }),
    );

    expect(screen.getByText('Compaction failed')).toBeTruthy();
    expect(screen.getByText('The model timed out.')).toBeTruthy();
  });

  it('falls back to JSON for other data', () => {
    renderWith(registered, compaction({ status: 'unknown' }));

    expect(screen.getByText(/"status": "unknown"/).className).toBe('fb-data-part');
  });
});

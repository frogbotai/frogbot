import { act, render, screen, waitFor, within } from '@testing-library/react';
import type { UIMessage } from 'ai';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import { LinkedRecords } from '../../../../packages/ui/src/chat/linked-records';
import { MessageList } from '../../../../packages/ui/src/chat/message-list';
import { MessagePart } from '../../../../packages/ui/src/chat/message-part';
import { useToolViews } from '../../../../packages/ui/src/chat/panel/tool-views';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';
import { SourceList } from '../../../../packages/ui/src/chat/source-list';
import { LiveContext } from '../../../../packages/ui/src/chat/use-paced-text';
import {
  type SidePanelContextValue,
  SidePanelProvider,
  useSidePanel,
} from '../../../../packages/ui/src/components/side-panel-host';

const adapter = { loadManifest: () => new Promise(() => undefined) } as never;
const sourceHref = ({ collection, id }: { collection: string; id: number | string }) =>
  `/admin/collections/${collection}/${id}`;

function withHref(children: ReactNode) {
  return (
    <ChatProvider adapter={adapter} sourceHref={sourceHref}>
      {children}
    </ChatProvider>
  );
}

const refunds = {
  type: 'source-document',
  sourceId: 'articles:12',
  mediaType: 'application/json',
  title: 'Refund policy',
  providerMetadata: { frogbot: { collection: 'articles', id: 12 } },
} as const;

const web = {
  type: 'source-url',
  sourceId: 'web-1',
  url: 'https://example.com/shipping',
  title: 'Shipping times',
} as const;

const answer: UIMessage = {
  id: 'a1',
  role: 'assistant',
  parts: [
    {
      type: 'dynamic-tool',
      toolName: 'search_articles',
      toolCallId: 'call-1',
      state: 'output-available',
      input: { query: 'refunds' },
      output: { hits: [{ id: 12, score: 1 }] },
    },
    refunds,
    { type: 'text', text: 'Refunds take five days.' },
    web,
  ],
};

describe('SourceList', () => {
  it("links a tool's record to the href the provider gives", () => {
    render(withHref(<SourceList parts={[refunds]} />));

    expect(screen.getByRole('link', { name: 'Refund policy' }).getAttribute('href')).toBe(
      '/admin/collections/articles/12',
    );
  });

  it('shows the title as text without a sourceHref or a record', () => {
    const { container } = render(
      <SourceList
        parts={[
          refunds,
          { type: 'source-document', sourceId: 'doc', mediaType: 'text/plain', title: 'Manual' },
        ]}
      />,
    );

    expect(screen.getByText('Refund policy').tagName).toBe('SPAN');
    expect(screen.getByText('Manual').tagName).toBe('SPAN');
    expect(container.querySelectorAll('[data-part="sources"] li')).toHaveLength(2);
  });

  it('renders nothing without sources', () => {
    const { container } = render(<SourceList parts={[{ type: 'text', text: 'Hi' }]} />);

    expect(container.innerHTML).toBe('');
  });

  it('lists the sources after the answer, outside the tool card, with web sources', () => {
    const { container } = render(withHref(<MessageList messages={[answer]} />));
    const list = container.querySelector<HTMLElement>('[data-part="sources"]')!;

    expect(list).toBeTruthy();
    expect(list.closest('.fb-tool-card')).toBeNull();
    expect(container.querySelectorAll('[data-part="sources"]')).toHaveLength(1);
    expect(
      screen.getByText('Refunds take five days.').compareDocumentPosition(list) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      within(list)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Refund policy', 'Shipping times']);
  });

  it('shows no list for a message without sources', () => {
    const { container } = render(
      <MessageList
        messages={[{ id: 'a2', role: 'assistant', parts: [{ type: 'text', text: 'Hi' }] }]}
      />,
    );

    expect(container.querySelector('[data-part="sources"]')).toBeNull();
  });
});

describe('MessagePart', () => {
  it('leaves source parts to the source list', () => {
    const { container } = render(
      <>
        <MessagePart part={refunds} />
        <MessagePart part={web} />
      </>,
    );

    expect(container.innerHTML).toBe('');
  });
});

describe('a source the answer links inline', () => {
  const recordFromHref = (href: string) => {
    const match = /^\/admin\/collections\/([^/]+)\/([^/]+)$/.exec(href);

    return match ? { collection: match[1], id: decodeURIComponent(match[2]) } : undefined;
  };

  const shipping = {
    type: 'source-document',
    sourceId: 'articles:14',
    mediaType: 'application/json',
    title: 'Shipping policy',
    providerMetadata: { frogbot: { collection: 'articles', id: 14 } },
  } as const;

  const message = (parts: UIMessage['parts']): UIMessage => ({
    id: 'a1',
    role: 'assistant',
    parts: [refunds, shipping, ...parts, web],
  });

  const text = (value: string, state?: 'streaming' | 'done'): UIMessage['parts'][number] => ({
    type: 'text',
    text: value,
    ...(state ? { state } : {}),
  });

  function renderAnswer(parts: UIMessage['parts']) {
    return render(
      <ChatProvider adapter={adapter} recordFromHref={recordFromHref} sourceHref={sourceHref}>
        <MessageList messages={[message(parts)]} />
      </ChatProvider>,
    );
  }

  const chips = (container: HTMLElement) =>
    [...container.querySelectorAll('[data-part="sources"] li')].map((item) => item.textContent);

  it('leaves out only the linked record, keeping the link as written', () => {
    const { container } = renderAnswer([
      text('See [the refund rules](/admin/collections/articles/12) for details.'),
    ]);

    const link = screen.getByRole('link', { name: 'the refund rules' });

    expect(link.className).toBe('fb-markdown__link');
    expect(link.getAttribute('href')).toBe('/admin/collections/articles/12');
    expect(chips(container)).toEqual(['Shipping policy', 'Shipping times']);
  });

  it('keeps the chip of a held open the answer links, so the reason still shows', () => {
    const { container } = renderAnswer([
      {
        type: 'tool-open_record',
        toolCallId: 'call-open',
        state: 'output-available',
        input: { collection: 'articles', id: 12 },
        output: {
          collection: 'articles',
          id: 12,
          status: 'held',
          reason: 'unsaved-changes',
          showing: 'Home',
        },
      },
      text('Open [Refund policy](/admin/collections/articles/12) to see it.'),
    ]);

    expect(chips(container).join(' ')).toContain('Open Refund policy');
    expect(screen.getByText('Not opened: you have unsaved changes on Home')).toBeTruthy();
  });

  it('matches a link by collection and id, with the id as text', () => {
    const { container } = renderAnswer([
      text('[Shipping](/admin/collections/articles/14) and [a post](/admin/collections/posts/12).'),
    ]);

    expect(chips(container)).toEqual(['Refund policy', 'Shipping times']);
  });

  it('keeps every chip when the answer names a record without linking it', () => {
    const { container } = renderAnswer([text('The Refund policy covers it: articles 12.')]);

    expect(container.querySelector('.fb-markdown__link')).toBeNull();
    expect(chips(container)).toEqual(['Refund policy', 'Shipping policy', 'Shipping times']);
  });

  it('keeps the chip for a link in code, an unsafe link, an external link or an unknown record', () => {
    const { container } = renderAnswer([
      text(
        [
          '`[Refund policy](/admin/collections/articles/12)`',
          '',
          '```',
          '[Refund policy](/admin/collections/articles/12)',
          '```',
          '',
          '[Refund](javascript:alert(1)) [elsewhere](https://example.com/admin/collections/articles/12)',
          '[a draft](/admin/collections/articles/99) [create](/admin/collections/articles)',
        ].join('\n'),
      ),
    ]);

    expect(chips(container)).toEqual(['Refund policy', 'Shipping policy', 'Shipping times']);
  });

  it('keeps a source that is no record, even with the same title as a linked one', () => {
    const { container } = render(
      <ChatProvider adapter={adapter} recordFromHref={recordFromHref} sourceHref={sourceHref}>
        <MessageList
          messages={[
            {
              id: 'a1',
              role: 'assistant',
              parts: [
                refunds,
                {
                  type: 'source-document',
                  sourceId: 'doc',
                  mediaType: 'text/plain',
                  title: 'Refund policy',
                },
                text('[Refund policy](/admin/collections/articles/12)'),
              ],
            },
          ]}
        />
      </ChatProvider>,
    );

    expect(chips(container)).toEqual(['Refund policy']);
    expect(container.querySelector('[data-part="sources"] span')?.textContent).toBe(
      'Refund policy',
    );
  });

  it("doesn't count a link in the thinking", () => {
    const { container } = renderAnswer([
      {
        type: 'reasoning',
        text: 'Check [refunds](/admin/collections/articles/12).',
        state: 'done',
      },
      text('Refunds take five days.'),
    ]);

    expect(chips(container)).toEqual(['Refund policy', 'Shipping policy', 'Shipping times']);
  });

  it("doesn't hide a chip in another message that links the record", () => {
    const { container } = render(
      <ChatProvider adapter={adapter} recordFromHref={recordFromHref} sourceHref={sourceHref}>
        <MessageList
          messages={[
            { id: 'a1', role: 'assistant', parts: [refunds, text('Refunds take five days.')] },
            {
              id: 'a2',
              role: 'assistant',
              parts: [text('[Refunds](/admin/collections/articles/12)')],
            },
          ]}
        />
      </ChatProvider>,
    );

    expect(chips(container)).toEqual(['Refund policy']);
  });

  it('hides the chip once a streamed link renders, and shows it again when the link goes', () => {
    const { container, rerender } = renderAnswer([
      text('See [the refund rules](/admin/collections/artic', 'streaming'),
    ]);

    expect(chips(container)).toEqual(['Refund policy', 'Shipping policy', 'Shipping times']);

    rerender(
      <ChatProvider adapter={adapter} recordFromHref={recordFromHref} sourceHref={sourceHref}>
        <MessageList
          messages={[message([text('See [the refund rules](/admin/collections/articles/12).')])]}
        />
      </ChatProvider>,
    );

    expect(chips(container)).toEqual(['Shipping policy', 'Shipping times']);

    rerender(
      <ChatProvider adapter={adapter} recordFromHref={recordFromHref} sourceHref={sourceHref}>
        <MessageList messages={[message([text('See the refund rules.')])]} />
      </ChatProvider>,
    );

    expect(chips(container)).toEqual(['Refund policy', 'Shipping policy', 'Shipping times']);
  });

  it('keeps every chip without recordFromHref', () => {
    const { container } = render(
      withHref(
        <MessageList messages={[message([text('[Refunds](/admin/collections/articles/12)')])]} />,
      ),
    );

    expect(chips(container)).toEqual(['Refund policy', 'Shipping policy', 'Shipping times']);
  });

  it('keeps every chip for parts and a list outside LinkedRecords', () => {
    const { container } = render(
      <ChatProvider adapter={adapter} recordFromHref={recordFromHref} sourceHref={sourceHref}>
        <MessagePart part={text('[Refunds](/admin/collections/articles/12)')} role="assistant" />
        <SourceList parts={[refunds]} />
      </ChatProvider>,
    );

    expect(chips(container)).toEqual(['Refund policy']);
  });

  it('hides the chip inside LinkedRecords in a custom message', () => {
    const { container } = render(
      <ChatProvider adapter={adapter} recordFromHref={recordFromHref} sourceHref={sourceHref}>
        <LinkedRecords>
          <MessagePart part={text('[Refunds](/admin/collections/articles/12)')} role="assistant" />
          <SourceList parts={[refunds, shipping]} />
        </LinkedRecords>
      </ChatProvider>,
    );

    expect(chips(container)).toEqual(['Shipping policy']);
  });

  it('lists a record once when a save named it again, with the latest title', () => {
    const saved = {
      ...refunds,
      title: 'Refund policy v2',
      providerMetadata: { frogbot: { collection: 'articles', id: 12, open: true } },
    };

    render(withHref(<SourceList parts={[refunds, web, saved]} />));

    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Refund policy v2',
      expect.stringContaining('Shipping times'),
    ]);
  });
});

describe('SourceList and the agent opening a record', () => {
  const opened = (
    status: string,
    extra: Record<string, unknown> = {},
    toolCallId = 'call-open',
  ) => ({
    type: 'tool-open_record',
    toolCallId,
    state: 'output-available',
    input: { collection: 'articles', id: 12 },
    output: { collection: 'articles', id: 12, status, ...extra },
  });

  const held = opened('held', { reason: 'unsaved-changes', showing: 'Home' });

  function renderList(parts: unknown[], { live = true, streamed = [] as string[] } = {}) {
    const panel: { current?: SidePanelContextValue } = {};

    function Probe() {
      const views = useToolViews();

      panel.current = useSidePanel();

      for (const id of streamed) views?.markStreamed(id);

      return null;
    }

    const view = render(
      <SidePanelProvider param={false}>
        <ChatProvider
          adapter={adapter}
          recordPanel={() => null}
          recordPreview={() => true}
          sourceHref={sourceHref}
        >
          <LiveContext value={live}>
            <Probe />
            <SourceList parts={parts as UIMessage['parts']} />
          </LiveContext>
        </ChatProvider>
      </SidePanelProvider>,
    );

    return { panel, ...view };
  }

  it('never opens a record on its own, even one a live reply marked open', () => {
    const marked = {
      ...refunds,
      providerMetadata: { frogbot: { collection: 'articles', id: 12, open: true } },
    };

    expect(renderList([marked]).panel.current?.entry).toBeUndefined();
  });

  it('offers Open on a held record, with the reason beside it and linked to it', () => {
    renderList([held, refunds]);

    const chip = screen.getByRole('link', { name: 'Open Refund policy' });
    const reason = document.getElementById(chip.getAttribute('aria-describedby') ?? '');

    expect(reason?.textContent).toBe('Not opened: you have unsaved changes on Home');
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('announces the reason once when this browser answered the open', async () => {
    renderList([held, refunds], { streamed: ['call-open'] });

    expect(await screen.findByRole('status')).toHaveProperty(
      'textContent',
      'Not opened: you have unsaved changes on Home',
    );
  });

  it('opens a held record through the panel on click', async () => {
    const { panel } = renderList([held, refunds]);

    act(() => screen.getByRole('link', { name: 'Open Refund policy' }).click());

    await waitFor(() =>
      expect(panel.current?.entry).toMatchObject({ id: 'articles/12', label: 'Refund policy' }),
    );
  });

  it('shows the plain chip once a later call showed the record, or when it was shown', () => {
    const { unmount } = renderList([held, refunds, opened('shown', {}, 'call-2')]);

    expect(screen.getByRole('link', { name: 'Refund policy' })).toBeTruthy();

    unmount();

    renderList([opened('unavailable', { reason: 'not-live' }), refunds]);

    expect(screen.getByRole('link', { name: 'Refund policy' })).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });
});

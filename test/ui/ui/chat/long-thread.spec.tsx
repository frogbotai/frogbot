import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { UIMessage } from 'ai';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MessageList } from '../../../../packages/ui/src/chat/message-list';
import { WaitingDecisionsContext } from '../../../../packages/ui/src/chat/waiting-decisions';

const VIEW = 400;

let rowHeight = 100;

function message(id: string, role: UIMessage['role'], text = id): UIMessage {
  return { id, role, parts: [{ type: 'text', text }] };
}

function thread(length: number, chat = 'm') {
  return Array.from({ length }, (_, index) =>
    message(`${chat}${index}`, index % 2 ? 'assistant' : 'user'),
  );
}

const ids = (messages: UIMessage[]) => messages.map(({ id }) => id);

const rows = () => [...document.querySelectorAll<HTMLElement>('.fb-message-list__item')];

const drawn = () => rows().map((row) => row.dataset.messageId);

const row = (id: string) => rows().find((item) => item.dataset.messageId === id)!;

const log = () => screen.getByRole('log');

const topOf = (id: string) => row(id).getBoundingClientRect().top;

const step = () => {
  act(() => {
    vi.advanceTimersToNextTimer();
  });
};

const fill = () => {
  for (let at = 0; at < 20; at++) step();
};

beforeEach(() => {
  rowHeight = 100;
  vi.useFakeTimers();

  const isScroller = (node: Element) => node.classList.contains('fb-message-list__scroller');

  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
    return isScroller(this) ? VIEW : 0;
  });

  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
    return isScroller(this) ? Math.max(VIEW, rows().length * rowHeight) : 0;
  });

  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const index = rows().indexOf(this);
    const scrolls = index !== -1 || this.classList.contains('fb-message-list__content');
    const top = scrolls ? Math.max(0, index) * rowHeight - log().scrollTop : 0;

    return { top, bottom: top + (index === -1 ? VIEW : rowHeight) } as DOMRect;
  });

  Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
    value: vi.fn(function (this: HTMLElement, { top }: ScrollToOptions) {
      this.scrollTop = top!;
    }),
    configurable: true,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollTo');
});

describe('a long thread', () => {
  it('opens on its newest messages, then draws the older ones above them', () => {
    const messages = thread(40);

    render(<MessageList messages={messages} />);

    expect(drawn()).toEqual(ids(messages.slice(-12)));

    step();

    expect(drawn()).toEqual(ids(messages.slice(-24)));

    fill();

    expect(drawn()).toEqual(ids(messages));
  });

  it('fills the view before it first shows when the messages are short', () => {
    rowHeight = 15;

    render(<MessageList messages={thread(200)} />);

    expect(drawn()).toHaveLength(36);
  });

  it('draws a thread of 12 messages in one go', () => {
    render(<MessageList messages={thread(12)} />);

    expect(drawn()).toHaveLength(12);
    expect(log().getAttribute('aria-live')).toBe('polite');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps every row when a thread grows past 12 messages', () => {
    const messages = thread(14);
    const { rerender } = render(<MessageList messages={messages.slice(0, 12)} />);

    rerender(<MessageList messages={messages.slice(0, 13)} />);

    expect(drawn()).toHaveLength(13);

    rerender(<MessageList messages={messages} />);

    expect(drawn()).toHaveLength(14);
  });

  it('keeps the message being read in place while older ones are drawn', () => {
    render(<MessageList messages={thread(40)} />);

    log().scrollTop = 0;
    fireEvent.wheel(log());
    fireEvent.scroll(log());

    expect(topOf('m28')).toBe(0);

    step();

    expect(drawn()[0]).toBe('m16');
    expect(topOf('m28')).toBe(0);

    fill();

    expect(drawn()[0]).toBe('m0');
    expect(topOf('m28')).toBe(0);
  });

  it('renders each row once while the thread fills', () => {
    const renders = new Map<string, number>();

    function Own({ id }: { id: string }) {
      renders.set(id, (renders.get(id) ?? 0) + 1);

      return id;
    }

    render(<MessageList messages={thread(60)} renderMessage={({ id }) => <Own id={id} />} />);
    fill();

    expect(renders.size).toBe(60);
    expect([...new Set(renders.values())]).toEqual([1]);
  });

  it('jumps from the rail to a message that is not drawn yet', () => {
    render(<MessageList messages={thread(40)} />);

    const ticks = within(screen.getByRole('navigation')).getAllByRole('button');

    expect(ticks).toHaveLength(20);

    fireEvent.click(ticks[1]);

    expect(topOf('m2')).toBe(16);

    fill();

    expect(drawn()).toHaveLength(40);
    expect(topOf('m2')).toBe(16);
  });

  it('marks the turn being read on the rail when its question is not drawn yet', () => {
    const messages = [
      message('q1', 'user'),
      message('q2', 'user'),
      ...Array.from({ length: 20 }, (_, index) => message(`a${index}`, 'assistant')),
    ];

    render(<MessageList messages={messages} />);

    expect(screen.getByRole('button', { current: true }).getAttribute('aria-label')).toContain(
      'q2',
    );
  });

  it('shows a reply that arrives while older messages are being drawn', () => {
    const messages = thread(39);
    const { rerender } = render(<MessageList messages={messages} pending />);

    const next = [...messages, message('reply', 'assistant', 'Fresh')];

    rerender(<MessageList messages={next} pending />);

    expect(drawn()).toEqual(ids(next.slice(-13)));

    fill();

    expect(drawn()).toEqual(ids(next));
  });

  it('keeps a sent message at the top, and the space below it, while older ones are drawn', () => {
    const messages = thread(40);
    const { container, rerender } = render(<MessageList messages={messages} />);
    const content = container.querySelector<HTMLElement>('.fb-message-list__content')!;

    rerender(<MessageList messages={[...messages, message('sent', 'user')]} />);

    expect(drawn()).toHaveLength(13);
    expect(topOf('sent')).toBe(0);
    expect(content.style.minHeight).toBe(`${12 * rowHeight + VIEW}px`);

    fill();

    expect(drawn()).toHaveLength(41);
    expect(topOf('sent')).toBe(0);
    expect(content.style.minHeight).toBe(`${40 * rowHeight + VIEW}px`);
  });

  it('opens another chat on its newest messages while the first is being drawn', () => {
    const { rerender } = render(<MessageList messages={thread(40)} />);

    step();

    const other = thread(40, 'other');

    rerender(<MessageList messages={other} />);

    expect(drawn()).toEqual(ids(other.slice(-12)));

    fill();

    expect(drawn()).toEqual(ids(other));
  });

  it('keeps the drawn rows when an earlier page of messages arrives', () => {
    const messages = thread(60);
    const { rerender } = render(<MessageList messages={messages.slice(30)} />);

    fill();

    const before = rows();

    rerender(<MessageList messages={messages} />);

    expect(rows()).toEqual(before);

    fill();

    expect(drawn()).toEqual(ids(messages));
    expect(rows().slice(30)).toEqual(before);
  });

  it('keeps every row when an older message is edited and sent again', () => {
    const messages = thread(40);
    const { rerender } = render(<MessageList messages={messages} />);

    fill();

    rerender(<MessageList messages={[...messages.slice(0, 20), message('m20', 'user', 'New')]} />);

    expect(drawn()).toEqual(ids(messages.slice(0, 21)));
    expect(row('m20').textContent).toBe('New');
  });

  it('counts and finds a waiting card at once', () => {
    render(
      <WaitingDecisionsContext value={{ inline: new Set(['call']), docked: new Set() }}>
        <MessageList
          messages={thread(40)}
          renderMessage={({ id }) =>
            id === 'm39' ? (
              <div data-waiting-tool-call="call" tabIndex={-1} style={{ height: 1 }} />
            ) : (
              id
            )
          }
        />
      </WaitingDecisionsContext>,
    );

    const card = document.querySelector<HTMLElement>('[data-waiting-tool-call]')!;

    card.getBoundingClientRect = () => ({ top: 900, bottom: 950 }) as DOMRect;
    fireEvent.scroll(log());
    fireEvent.click(screen.getByRole('button', { name: 'Waiting for your answer' }));

    expect(document.activeElement).toBe(card);
    expect(drawn()).toHaveLength(12);
  });

  it('announces a reply that ends while older messages, kept quiet, are being drawn', () => {
    const messages = thread(40);
    const { rerender } = render(<MessageList messages={messages} />);
    const live = (id: string) => row(id).closest('[aria-live]')!.getAttribute('aria-live');

    rerender(<MessageList messages={[...messages, message('reply', 'assistant')]} />);

    expect(drawn()).toHaveLength(13);
    expect(live('reply')).toBe('polite');

    fill();

    expect(new Set(ids(messages.slice(0, 28)).map(live))).toEqual(new Set(['off']));
    expect(live('reply')).toBe('polite');
  });

  it('hydrates server markup of the newest messages without a mismatch', () => {
    const messages = thread(40);
    const container = document.body.appendChild(document.createElement('div'));
    const mismatch = vi.fn();

    container.innerHTML = renderToString(<MessageList messages={messages} />);

    expect(drawn()).toEqual(ids(messages.slice(-12)));

    render(<MessageList messages={messages} />, {
      container,
      hydrate: true,
      onRecoverableError: mismatch,
    });

    fill();

    expect(mismatch).not.toHaveBeenCalled();
    expect(drawn()).toEqual(ids(messages));
  });
});

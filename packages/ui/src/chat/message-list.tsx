'use client';

import type { UIMessage } from 'ai';
import {
  type HTMLAttributes,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import ArrowDownIcon from '../icons/icons/ArrowDownIcon.js';
import { LinkedRecords } from './linked-records.js';
import { Message } from './message.js';
import { MessageParts } from './message-parts.js';
import { MessageRows } from './message-rows.js';
import { composerHeight, MessageScrubber, remOf } from './message-scrubber.js';
import { SourceList } from './source-list.js';
import { ROWS_PER_STEP, useDrawnRows } from './use-drawn-rows.js';
import { LiveContext } from './use-paced-text.js';
import type { TurnClock } from './use-turn-clock.js';
import { onUserScroll, prefersReducedMotion } from './user-scroll.js';
import { useWaitingDecisions, WAITING_SELECTOR } from './waiting-decisions.js';
import { WorkingIndicator } from './working.js';

export interface MessageListProps extends HTMLAttributes<HTMLDivElement> {
  /** The running turn's clock; its age shows after the logo below the thread. */
  clock?: TurnClock;
  /** The logo that pulses below the thread while the agent works; defaults to the FrogBot favicon. */
  icon?: ReactNode;
  messages: UIMessage[];
  /** The agent is working on a reply: the logo below the thread pulses. */
  pending?: boolean;
  renderMessage?: (message: UIMessage) => ReactNode;
}

function detached(scroller: HTMLElement) {
  const last = [
    ...scroller.querySelectorAll(':scope > .fb-message-list__content > .fb-message-list__item'),
  ].at(-1);

  if (!last) return false;

  return last.getBoundingClientRect().bottom - band(scroller).bottom > 48;
}

function band(scroller: HTMLElement) {
  const top = scroller.getBoundingClientRect().top;

  return { top, bottom: top + scroller.clientHeight - composerHeight(scroller) };
}

function waitingCard(scroller: HTMLElement) {
  return scroller.querySelector<HTMLElement>(WAITING_SELECTOR);
}

function waitingAway(scroller: HTMLElement) {
  const card = waitingCard(scroller);

  if (!card) return false;

  const view = band(scroller);
  const rect = card.getBoundingClientRect();

  return rect.bottom <= view.top || rect.top >= view.bottom;
}

function waitingLabel(count: number) {
  return count > 1 ? `${count} waiting for your answer` : 'Waiting for your answer';
}

function blurJump(button: HTMLElement | null, scroller: HTMLElement | null) {
  if (button && scroller && button.contains(document.activeElement)) {
    scroller.focus({ preventScroll: true });
  }
}

function rowOf(content: HTMLElement | null, id: string) {
  return [...(content?.children ?? [])].find(
    (child) => child instanceof HTMLElement && child.dataset.messageId === id,
  );
}

function glide(scroller: HTMLElement, top: number, still: boolean) {
  const reduce = still || prefersReducedMotion();
  const target = reduce || Math.abs(scroller.scrollTop - top) < 1 ? null : top;

  scroller.scrollTo({ top, behavior: reduce ? 'auto' : 'smooth' });

  return target;
}

export function MessageList({
  className,
  clock,
  icon,
  messages,
  pending = false,
  renderMessage,
  ...props
}: MessageListProps) {
  const ref = useRef<HTMLDivElement>(null);
  const jumpRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const moving = useRef<number | null>(null);
  const seen = useRef<{ first?: string; last?: string }>(undefined);
  const [showJump, setShowJump] = useState(false);
  const [cardAway, setCardAway] = useState(false);
  const { start, drawTo } = useDrawnRows(messages, pending, ref);
  const filling = start > 0;
  const waitingCount = useWaitingDecisions().inline.size;
  const [pinned, setPinned] = useState<string | null>(null);
  const pinnedRef = useRef(pinned);
  const wasPending = useRef(pending);

  pinnedRef.current = pinned;

  const rows = useMemo(
    () =>
      messages.map((message, index) => (
        <div
          key={message.id}
          aria-live={index < messages.length - ROWS_PER_STEP ? 'off' : undefined}
          className="fb-message-list__item"
          data-message-id={message.id}
        >
          <LiveContext value={pending && message === messages.at(-1)}>
            {renderMessage ? (
              renderMessage(message)
            ) : (
              <Message role={message.role}>
                <LinkedRecords>
                  <MessageParts id={message.id} parts={message.parts} role={message.role} />
                  <SourceList parts={message.parts} />
                </LinkedRecords>
              </Message>
            )}
          </LiveContext>
        </div>
      )),
    [messages, pending, renderMessage],
  );

  useEffect(() => {
    if (wasPending.current && !pending) follow.current = false;

    wasPending.current = pending;
  }, [pending]);

  useLayoutEffect(() => {
    const scroller = ref.current;
    const content = contentRef.current;

    if (!scroller || !content) return;

    const measure = () => {
      setCardAway(waitingAway(scroller));

      if (moving.current !== null) return;

      const away = detached(scroller);
      const shown = away || pinnedRef.current !== null;

      if (away) follow.current = false;

      if (!shown) blurJump(jumpRef.current, scroller);

      setShowJump(shown);
    };

    let lastTop = scroller.scrollTop;
    let lastHeight = scroller.scrollHeight;
    let inputAt = -Infinity;

    const onScroll = () => {
      const { clientHeight, scrollHeight, scrollTop } = scroller;
      const up = scrollTop < lastTop;
      const shrank = scrollHeight < lastHeight;

      lastTop = scrollTop;
      lastHeight = scrollHeight;

      if (
        follow.current &&
        up &&
        !shrank &&
        scrollHeight - scrollTop - clientHeight >= 8 &&
        performance.now() - inputAt < 150
      ) {
        follow.current = false;
      }

      const target = moving.current;

      if (target !== null) {
        const end = Math.min(target, scroller.scrollHeight - scroller.clientHeight);

        if (Math.abs(scroller.scrollTop - end) >= 1) return;

        moving.current = null;
      }

      measure();
    };

    const onScrollEnd = () => {
      moving.current = null;
      measure();
    };

    const onResize = () => {
      if (follow.current) {
        moving.current = null;
        scroller.scrollTop = scroller.scrollHeight;
      }

      measure();
    };

    const observer = new ResizeObserver(onResize);

    observer.observe(scroller);
    observer.observe(content, { box: 'border-box' });
    scroller.addEventListener('scroll', onScroll, { passive: true });
    scroller.addEventListener('scrollend', onScrollEnd, { passive: true });

    const stop = onUserScroll(scroller, () => {
      inputAt = performance.now();
      moving.current = null;
    });

    return () => {
      observer.disconnect();
      scroller.removeEventListener('scroll', onScroll);
      scroller.removeEventListener('scrollend', onScrollEnd);
      stop();
    };
  }, []);

  useLayoutEffect(() => {
    const scroller = ref.current;
    const content = contentRef.current;
    const first = messages[0]?.id;
    const last = messages.at(-1);
    const before = seen.current;

    seen.current = { first, last: last?.id };

    if (!scroller || !content) return;

    const opened = before?.first !== first;
    const sent =
      last?.role === 'user' && last.id !== before?.last && (!opened || messages.length === 1);

    if (sent) {
      const row = rowOf(content, last.id);

      if (!row) return;

      const view = scroller.getBoundingClientRect().top;
      const rowTop = row.getBoundingClientRect().top;
      const offset = parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0;
      const above = rowTop - content.getBoundingClientRect().top - offset;

      content.style.minHeight = `${above + scroller.clientHeight}px`;
      follow.current = false;
      setPinned(null);
      blurJump(jumpRef.current, scroller);
      setShowJump(false);
      moving.current = glide(scroller, scroller.scrollTop + rowTop - view - offset, filling);

      return;
    }

    if (!opened) return;

    content.style.minHeight = '';
    follow.current = true;
    moving.current = null;
    scroller.scrollTop = scroller.scrollHeight;
  }, [messages, filling]);

  useLayoutEffect(() => {
    const scroller = ref.current;

    setCardAway(scroller ? waitingAway(scroller) : false);
  }, [messages, waitingCount]);

  const waiting = waitingCount > 0 && cardAway;
  const shown = showJump || waiting;

  const jumpToLatest = () => {
    const scroller = ref.current;

    follow.current = pending;
    moving.current = null;
    setPinned(null);
    blurJump(jumpRef.current, scroller);
    setShowJump(false);

    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  };

  const jumpToWaiting = () => {
    const scroller = ref.current;
    const card = scroller && waitingCard(scroller);

    if (!scroller || !card) return;

    const offset = parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0;

    follow.current = false;
    setPinned(null);

    moving.current = glide(
      scroller,
      scroller.scrollTop + card.getBoundingClientRect().top - band(scroller).top - offset,
      filling,
    );

    card.focus({ preventScroll: true });
  };

  const jumpTo = (id: string) => {
    drawTo(id);

    const scroller = ref.current;
    const row = rowOf(contentRef.current, id);

    if (!scroller || !row) return;

    const top = row.getBoundingClientRect().top - scroller.getBoundingClientRect().top;

    follow.current = false;
    setPinned(id);
    setShowJump(true);
    glide(scroller, scroller.scrollTop + top - remOf(document.documentElement), filling);
  };

  return (
    <div className="fb-message-list">
      <div
        ref={ref}
        aria-live="polite"
        className={`fb-message-list__scroller${className ? ` ${className}` : ''}`}
        role="log"
        tabIndex={-1}
        {...props}
      >
        <div ref={contentRef} className="fb-message-list__content">
          <MessageRows contentRef={contentRef} scrollerRef={ref} start={start}>
            {rows}
          </MessageRows>
          <WorkingIndicator active={pending} clock={clock} icon={icon} />
        </div>
      </div>
      <button
        ref={jumpRef}
        type="button"
        aria-label={waiting ? waitingLabel(waitingCount) : 'Jump to latest'}
        className="fb-message-list__jump fb-slide-down-1"
        data-shown={shown || undefined}
        data-waiting={waiting || undefined}
        inert={!shown}
        onClick={waiting ? jumpToWaiting : jumpToLatest}
      >
        {waiting && (
          <>
            <span aria-hidden="true" className="fb-message-list__jump-dot" />
            <span className="fb-message-list__jump-label">{waitingLabel(waitingCount)}</span>
          </>
        )}
        <ArrowDownIcon className="fb-message-list__jump-icon" />
      </button>
      <MessageScrubber
        messages={messages}
        pinned={pinned}
        scrollerRef={ref}
        onJump={jumpTo}
        onUnpin={() => setPinned(null)}
      />
    </div>
  );
}

import type { UIMessage } from 'ai';
import { type RefObject, startTransition, useEffect, useLayoutEffect, useState } from 'react';
import { flushSync } from 'react-dom';

export const ROWS_PER_STEP = 12;

function stepBack(messages: UIMessage[], from: number) {
  return messages[Math.max(0, from - ROWS_PER_STEP)]?.id;
}

/**
 * Which messages of a thread are drawn. A thread opens on its newest messages, enough to fill the
 * view, and the older ones follow in steps, so a long chat shows at once and the page keeps
 * answering.
 */
export function useDrawnRows(
  messages: UIMessage[],
  pending: boolean,
  scrollerRef: RefObject<HTMLElement | null>,
) {
  const [oldest, setOldest] = useState(() => stepBack(messages, messages.length));
  const found = messages.findIndex((message) => message.id === oldest);
  const start = found === -1 ? Math.max(0, messages.length - ROWS_PER_STEP) : found;

  if (found === -1 && oldest !== messages[start]?.id) setOldest(messages[start]?.id);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;

    if (!scroller?.clientHeight || start === 0) return;

    if (scroller.scrollHeight <= scroller.clientHeight) setOldest(stepBack(messages, start));
  }, [messages, scrollerRef, start]);

  useEffect(() => {
    if (start === 0) return;

    const step = () => setOldest(stepBack(messages, start));

    const timer = setTimeout(() => (pending ? step() : startTransition(step)), 0);

    return () => clearTimeout(timer);
  }, [messages, pending, start]);

  const drawTo = (id: string) => {
    const index = messages.findIndex((message) => message.id === id);

    if (index < start) flushSync(() => setOldest(stepBack(messages, index)));
  };

  return { start, drawTo };
}

'use client';

import type { ReasoningUIPart } from 'ai';
import { useLayoutEffect, useRef, useState } from 'react';

import ChevronDownIcon from '../icons/icons/ChevronDownIcon.js';
import { formatElapsed } from './format-elapsed.js';
import { Markdown } from './markdown.js';
import { Thinking } from './thinking.js';
import { useLive, usePacedText } from './use-paced-text.js';

function useThoughtFor(live: boolean) {
  const startedAt = useRef<number>(undefined);
  const [duration, setDuration] = useState<number>();

  useLayoutEffect(() => {
    if (live) startedAt.current ??= Date.now();
    else if (startedAt.current !== undefined) {
      const started = startedAt.current;

      setDuration(
        (current) => current ?? Math.max(1, Math.round((Date.now() - started) / 1000)) * 1000,
      );
    }
  }, [live]);

  return duration;
}

export function ReasoningPart({ part }: { part: ReasoningUIPart }) {
  const live = useLive(part.state);
  const text = usePacedText(part.text, live);
  const duration = useThoughtFor(live);

  if (part.state !== 'streaming' && !part.text.trim()) return null;

  return (
    <details className="fb-reasoning-part" data-part="reasoning" data-state={part.state}>
      <summary className="fb-reasoning-part__summary">
        {live ? (
          <Thinking />
        ) : duration === undefined ? (
          'Thought'
        ) : (
          `Thought for ${formatElapsed(duration)}`
        )}
        <ChevronDownIcon className="fb-reasoning-part__chevron" aria-hidden />
      </summary>
      <div className="fb-reasoning-part__content">
        <Markdown>{text}</Markdown>
      </div>
    </details>
  );
}

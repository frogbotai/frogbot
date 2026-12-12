'use client';

import type { ReasoningUIPart } from 'ai';
import { useLayoutEffect, useRef, useState } from 'react';

import ChevronDownIcon from '../icons/icons/ChevronDownIcon.js';
import { formatDuration } from './format-elapsed.js';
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

      setDuration((current) => current ?? Date.now() - started);
    }
  }, [live]);

  return duration;
}

export function ReasoningPart({ part }: { part: ReasoningUIPart }) {
  const live = useLive(part.state);
  const text = usePacedText(part.text, live);
  const duration = useThoughtFor(live);
  const label = duration === undefined ? undefined : formatDuration(duration);

  if (part.state !== 'streaming' && !part.text.trim()) return null;

  return (
    <details className="fb-reasoning-part" data-part="reasoning" data-state={part.state}>
      <summary className="fb-reasoning-part__summary">
        {live ? <Thinking /> : label ? `Thought for ${label}` : 'Thought'}
        <ChevronDownIcon className="fb-reasoning-part__chevron" aria-hidden />
      </summary>
      <div className="fb-reasoning-part__content">
        <Markdown>{text}</Markdown>
      </div>
    </details>
  );
}

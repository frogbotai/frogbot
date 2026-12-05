'use client';

import { type ReactNode, useEffect, useState } from 'react';

import FrogBotFavicon from '../icons/icons/FrogBotFavicon.js';
import { formatElapsed } from './format-elapsed.js';
import type { TurnClock } from './use-turn-clock.js';

export interface WorkingIndicatorProps {
  /** The agent is working: the logo pulses and screen readers hear "Working". */
  active: boolean;
  /** The running turn's clock: while active and not hidden, its age shows after the logo. */
  clock?: TurnClock;
  /** The logo; defaults to the FrogBot favicon. */
  icon?: ReactNode;
}

function ElapsedTime({ pausedMs, startedAt }: { pausedMs: number; startedAt: number }) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;

    const tick = () => {
      const current = Date.now();

      setNow(current);
      timer = setTimeout(tick, 1000 - ((current - startedAt - pausedMs) % 1000));
    };

    timer = setTimeout(tick, 1000 - ((Date.now() - startedAt - pausedMs) % 1000));

    return () => clearTimeout(timer);
  }, [pausedMs, startedAt]);

  return (
    <span aria-hidden className="fb-working__time">
      {formatElapsed(now - startedAt - pausedMs)}
    </span>
  );
}

/**
 * A row below the thread that always keeps its height; its logo pulses while the agent works,
 * followed by the turn's age when a clock is given. The status region is always exposed and gets
 * its text only after it is in the tree, so screen readers announce "Working" once per run; the
 * counter is hidden from them, so its ticks are never announced.
 */
export function WorkingIndicator({ active, clock, icon }: WorkingIndicatorProps) {
  const [announced, setAnnounced] = useState(false);

  useEffect(() => setAnnounced(active), [active]);

  return (
    <div className="fb-working" data-active={active || undefined}>
      <span aria-hidden className="fb-working__logo">
        {icon ?? <FrogBotFavicon />}
      </span>
      {active && clock && !clock.hidden ? (
        <ElapsedTime
          key={`${clock.startedAt}:${clock.pausedMs}`}
          pausedMs={clock.pausedMs}
          startedAt={clock.startedAt}
        />
      ) : null}
      <span className="fb-working__label" role="status">
        {active && announced ? 'Working' : null}
      </span>
    </div>
  );
}

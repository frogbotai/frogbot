import type { HTMLAttributes, ReactNode } from 'react';

import { AgentAvatar } from './agent-avatar.js';
import type { ResolvedUserAvatar } from './resolve-user-avatar.js';
import { UserAvatar } from './user-avatar.js';
import { formatValue } from './value.js';

export type ActivityItem = {
  /** What happened, after the actor's name: `moved this to Won`. */
  action: ReactNode;
  /**
   * Who did it, with the picture `resolveUserAvatar` gives: `src`, `email`, `gravatar` and `colorSeed`.
   * `agent: true` marks an AI agent.
   */
  actor: ResolvedUserAvatar & { agent?: boolean; name: string };
  /** A quote, comment or diff shown under the line. */
  detail?: ReactNode;
  /** Stable key. */
  id: string;
  /** When it happened. */
  time: Date | number | string;
};

export type ActivityFeedProps = Omit<HTMLAttributes<HTMLOListElement>, 'children'> & {
  /** Newest first or oldest first, as given. */
  items: ActivityItem[];
  /** Reference time for "2 hours ago". Default now. */
  now?: Date | number;
};

function isoTime(time: ActivityItem['time']): string | undefined {
  const date = new Date(time);

  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** A record's history: who did what and when, people and agents alike. */
export function ActivityFeed({ className, items, now, ...props }: ActivityFeedProps) {
  return (
    <ol className={`fb-activity${className ? ` ${className}` : ''}`} {...props}>
      {items.map((item) => (
        <li className="fb-activity__item" key={item.id}>
          {item.actor.agent ? (
            <AgentAvatar className="fb-activity__avatar" name={item.actor.name} />
          ) : (
            <UserAvatar
              className="fb-activity__avatar"
              colorSeed={item.actor.colorSeed}
              email={item.actor.email}
              gravatar={item.actor.gravatar}
              name={item.actor.name}
              size={24}
              src={item.actor.src}
            />
          )}
          <div className="fb-activity__body">
            <p className="fb-activity__line">
              <span className="fb-activity__actor">{item.actor.name}</span> {item.action}
              <time className="fb-activity__time" dateTime={isoTime(item.time)}>
                {formatValue(item.time, { format: 'relative', now })}
              </time>
            </p>
            {item.detail && <div className="fb-activity__detail">{item.detail}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

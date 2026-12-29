import { BellIcon } from '@frogbotai/ui/icons';
import { formatAdminURL } from 'frogbot';

import { BellLink } from '../client/BellLink.js';
import { INBOX_PATH, notificationsCustomKey } from '../shared.js';
import type { NotificationsConfig } from '../types.js';

type BellFrogBot = {
  config: { custom?: Record<string, unknown>; routes: { admin: string } };
  count: (args: {
    collection: string;
    overrideAccess: false;
    req: unknown;
    where: Record<string, unknown>;
  }) => Promise<{ totalDocs: number }>;
};

/** The server props FrogBot gives a header action that the bell reads. */
export type NotificationsBellProps = {
  req?: { frogbot?: BellFrogBot };
  user?: { collection?: string; id: number | string } | null;
};

/**
 * The admin header's bell: links to the inbox and shows how many notifications are unread. It is
 * a server component, so the count is read again on every page change, and `BellLink` checks it
 * every 30 seconds in between.
 */
export async function NotificationsBell({ req, user }: NotificationsBellProps) {
  const frogbot = req?.frogbot;
  const options = frogbot?.config.custom?.[notificationsCustomKey] as
    NotificationsConfig | undefined;

  if (!frogbot || !options || !user || user.collection !== options.userSlug) return null;

  const { totalDocs } = await frogbot
    .count({
      collection: options.slug,
      overrideAccess: false,
      req,
      where: { and: [{ user: { equals: user.id } }, { readAt: { exists: false } }] },
    })
    .catch(() => ({ totalDocs: 0 }));

  const href = formatAdminURL({ adminRoute: frogbot.config.routes.admin, path: INBOX_PATH });

  return (
    <BellLink href={href} slug={options.slug} unread={totalDocs}>
      <BellIcon aria-hidden size={16} />
    </BellLink>
  );
}

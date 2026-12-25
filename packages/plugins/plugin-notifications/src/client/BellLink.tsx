'use client';

import './Notifications.css';

import { PayloadLink, useConfig } from '@frogbotai/ui/admin';
import { type ReactNode, useEffect, useState } from 'react';

import { adminPath, badge, BELL_POLL_MS, INBOX_PATH } from '../shared.js';

/** Props for `BellLink`. */
export type BellLinkProps = {
  adminRoute: string;
  children: ReactNode;
  /** The notifications collection's slug, for checking the count. */
  slug: string;
  /** The unread count the server read. */
  unread: number;
};

async function fetchUnread(url: string): Promise<number | undefined> {
  try {
    const response = await fetch(url, { credentials: 'include' });
    const body: unknown = response.ok ? await response.json() : undefined;
    const totalDocs = (body as { totalDocs?: unknown } | undefined)?.totalDocs;

    return typeof totalDocs === 'number' ? totalDocs : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The bell's link to the inbox, with the unread count as a badge. While the page stays open it
 * checks the count every 30 seconds, skipping checks while the tab is hidden.
 */
export function BellLink({ adminRoute, children, slug, unread: fromServer }: BellLinkProps) {
  const { config } = useConfig();
  const [checked, setChecked] = useState<{ count: number; fromServer: number }>();
  const unread = checked?.fromServer === fromServer ? checked.count : fromServer;
  const label = unread ? `Notifications, ${unread} unread` : 'Notifications';

  useEffect(() => {
    const url = `${config.routes.api}/${slug}/count?where[readAt][exists]=false`;
    const timer = setInterval(async () => {
      if (document.hidden) return;

      const count = await fetchUnread(url);

      if (count !== undefined) setChecked({ count, fromServer });
    }, BELL_POLL_MS);

    return () => clearInterval(timer);
  }, [config.routes.api, fromServer, slug]);

  return (
    <PayloadLink aria-label={label} className="fb-bell" href={adminPath(adminRoute, INBOX_PATH)}>
      {children}
      {unread ? <span className="fb-bell__badge">{badge(unread)}</span> : null}
    </PayloadLink>
  );
}

import type { ServerProps } from 'payload';
import type { ReactNode } from 'react';

import { ViewerTimeClient } from './index.client.js';
import { TIME_ZONE_COOKIE, viewerTimeZone } from './zone.js';

export type ViewerTimeProviderProps = Pick<ServerProps, 'payload' | 'server'> & {
  children?: ReactNode;
};

/**
 * The admin's root provider for dates: reads the viewer's zone from the `frogbot-tz` cookie,
 * else `admin.timezones.defaultTimezone`, else UTC, and the request time, so server-rendered
 * dates already read as the browser will write them.
 */
export async function ViewerTimeProvider({ children, payload, server }: ViewerTimeProviderProps) {
  const cookies = server ? await server.getCookies() : undefined;
  const timeZone = viewerTimeZone({
    cookie: cookies?.get(TIME_ZONE_COOKIE)?.value,
    defaultTimezone: payload?.config.admin.timezones?.defaultTimezone,
  });

  return (
    <ViewerTimeClient now={Date.now()} timeZone={timeZone}>
      {children}
    </ViewerTimeClient>
  );
}

import { handleAuthRedirect } from '@payloadcms/ui/utilities/handleAuthRedirect';
import type { AdminViewServerProps } from 'payload';
import { formatAdminURL } from 'payload/shared';

/**
 * Sends someone without admin access to log in, then back to `path`. Payload leaves this to custom
 * views.
 */
export function redirectWithoutAccess(
  { initPageResult, payload, searchParams, server }: AdminViewServerProps,
  path: `/${string}`,
): void {
  if (initPageResult.permissions.canAccessAdmin) return;

  server.redirect(
    handleAuthRedirect({
      config: payload.config,
      route: formatAdminURL({ adminRoute: payload.config.routes.admin, path }).replace(/\/$/, ''),
      searchParams: Object.fromEntries(
        Object.entries(searchParams ?? {}).filter(
          (entry): entry is [string, string | string[]] => entry[1] !== undefined,
        ),
      ),
      user: initPageResult.req.user ?? undefined,
    }),
  );
}

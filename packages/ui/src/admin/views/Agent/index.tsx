import { handleAuthRedirect } from '@payloadcms/ui/utilities/handleAuthRedirect';
import { attachRegisteredFrogBot, listAgentPages } from 'frogbot/internal';
import type { AdminViewServerProps } from 'payload';
import { formatAdminURL } from 'payload/shared';

import { DefaultTemplate } from '../../templates/Default/index.js';
import { AgentChatView } from '../Chat/AgentChatView.js';

type AgentViewProps = AdminViewServerProps & { routeSegments?: string[] };

/**
 * An agent's chat page: `/agents/<slug>` opens a new chat and `/agents/<slug>/<chatId>` an existing
 * one, locked to that agent. An agent without a page for this person, such as a subagent, a hidden
 * agent, one with `admin.page: false` or one their `access` refuses, is not found.
 */
export async function AgentView(props: AgentViewProps) {
  const { initPageResult, params, payload, searchParams } = props;
  const req = initPageResult.req;
  const segments = props.routeSegments ?? (params?.segments as string[] | undefined) ?? [];
  const [, slug, chatId, ...rest] = segments;
  const adminRoute = payload.config.routes.admin;

  if (!initPageResult.permissions.canAccessAdmin) {
    props.server.redirect(
      handleAuthRedirect({
        config: payload.config,
        route: formatAdminURL({ adminRoute, path: `/${segments.join('/')}` }),
        searchParams: Object.fromEntries(
          Object.entries(searchParams ?? {}).filter(
            (entry): entry is [string, string | string[]] => entry[1] !== undefined,
          ),
        ),
        user: req.user ?? undefined,
      }),
    );
  }

  if (!slug || rest.length > 0) return props.server.notFound();

  const frogbotReq = attachRegisteredFrogBot(req);
  const page = (await listAgentPages({ req: frogbotReq })).find((entry) => entry.slug === slug);

  if (!page) return props.server.notFound();

  return (
    <DefaultTemplate
      i18n={req.i18n}
      locale={initPageResult.locale}
      params={params}
      permissions={initPageResult.permissions}
      req={frogbotReq}
      searchParams={searchParams}
      user={req.user ?? undefined}
      visibleEntities={initPageResult.visibleEntities}
    >
      <AgentChatView
        agent={page.slug}
        basePath={formatAdminURL({ adminRoute, path: `/agents/${encodeURIComponent(page.slug)}` })}
        {...(chatId === undefined ? {} : { chatId })}
        notFound={props.server.notFound}
        payload={payload}
        user={req.user ?? undefined}
      />
    </DefaultTemplate>
  );
}

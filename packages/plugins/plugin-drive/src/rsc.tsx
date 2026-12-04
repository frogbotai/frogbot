import { SetStepNav } from '@frogbotai/ui/admin';
import { DefaultTemplate } from '@frogbotai/ui/admin/rsc';
import { attachRegisteredFrogBot } from 'frogbot/internal';
import type { AdminViewServerProps } from 'payload';

import { DriveAdmin } from './client/DriveAdmin.js';

function query(searchParams: AdminViewServerProps['searchParams']): string {
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(searchParams ?? {})) {
    if (typeof value === 'string') params.set(key, value);
  }

  return params.toString();
}

/** The admin's Drive page at `/drive`, inside the admin's sidebar and header. */
export function DriveView({ initPageResult, params, payload, searchParams }: AdminViewServerProps) {
  const req = attachRegisteredFrogBot(initPageResult.req);

  return (
    <DefaultTemplate
      i18n={initPageResult.req.i18n}
      locale={initPageResult.locale}
      params={params}
      permissions={initPageResult.permissions}
      req={req}
      searchParams={searchParams}
      user={initPageResult.req.user ?? undefined}
      visibleEntities={initPageResult.visibleEntities}
    >
      <SetStepNav nav={[{ label: 'Drive' }]} />
      <DriveAdmin apiRoute={payload.config.routes.api} query={query(searchParams)} />
    </DefaultTemplate>
  );
}

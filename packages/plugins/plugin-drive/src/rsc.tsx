import { SetStepNav } from '@frogbotai/ui/admin';
import { DefaultTemplate, resolveArtifactKinds } from '@frogbotai/ui/admin/rsc';
import type { AdminViewServerProps } from 'frogbot';
import type { Payload } from 'payload';

import { DriveAdmin } from './client/DriveAdmin.js';

type DriveViewProps = AdminViewServerProps & { payload: Payload };

function query(searchParams: AdminViewServerProps['searchParams']): string {
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(searchParams ?? {})) {
    if (typeof value === 'string') params.set(key, value);
  }

  return params.toString();
}

/** The admin's Drive page at `/drive`, inside the admin's sidebar and header. */
export function DriveView({ initPageResult, params, payload, searchParams, user }: DriveViewProps) {
  const { req } = initPageResult;

  return (
    <DefaultTemplate
      i18n={req.i18n}
      locale={initPageResult.locale}
      params={params}
      permissions={initPageResult.permissions}
      req={req}
      searchParams={searchParams}
      user={user}
      visibleEntities={initPageResult.visibleEntities}
    >
      <SetStepNav nav={[{ label: 'Drive' }]} />
      <DriveAdmin
        apiRoute={req.frogbot.config.routes.api}
        artifactKinds={resolveArtifactKinds(payload)}
        query={query(searchParams)}
      />
    </DefaultTemplate>
  );
}

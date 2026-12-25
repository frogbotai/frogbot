import { SetStepNav } from '@frogbotai/ui/admin';
import { DefaultTemplate } from '@frogbotai/ui/admin/rsc';
import type { ArtifactKinds, ArtifactViewProps } from '@frogbotai/ui/chat/artifacts';
import type { AdminViewServerProps } from 'frogbot';
import type { Payload, PayloadComponent } from 'payload';
import { getFromImportMap } from 'payload/shared';
import type { ComponentType } from 'react';

import { DriveAdmin } from './client/DriveAdmin.js';

type DriveViewProps = AdminViewServerProps & { payload: Payload };

function query(searchParams: AdminViewServerProps['searchParams']): string {
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(searchParams ?? {})) {
    if (typeof value === 'string') params.set(key, value);
  }

  return params.toString();
}

function resolveArtifactKinds(payload: Payload): ArtifactKinds | undefined {
  const adminComponents = payload.config?.admin?.components as
    { chat?: { artifactKinds?: Record<string, { Component: PayloadComponent }> } } | undefined;

  const registered = adminComponents?.chat?.artifactKinds;

  if (!registered) return undefined;

  const entries = Object.entries(registered).flatMap(([slug, { Component }]) => {
    const resolved = getFromImportMap<ComponentType<ArtifactViewProps<never>>>({
      importMap: payload.importMap,
      PayloadComponent: Component,
      schemaPath: '',
    });

    return resolved ? [[slug, resolved] as const] : [];
  });

  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

/** The admin's Drive page at `/drive`, inside the admin's sidebar and header. */
export function DriveView({ initPageResult, params, payload, searchParams, user }: DriveViewProps) {
  const { req } = initPageResult;
  const artifactKinds = resolveArtifactKinds(payload);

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
        artifactKinds={artifactKinds}
        query={query(searchParams)}
      />
    </DefaultTemplate>
  );
}

import { SetStepNav } from '@frogbotai/ui/admin';
import { DefaultTemplate } from '@frogbotai/ui/admin/rsc';
import type { AdminViewServerProps } from 'frogbot';

import { ConnectCard } from './ConnectCard';

/** Where to point a client, which model to ask for, and where to make a key. */
export function ConnectView({
  initPageResult,
  params,
  searchParams,
  user,
}: AdminViewServerProps) {
  const { permissions, req } = initPageResult;

  return (
    <DefaultTemplate
      i18n={req.i18n}
      locale={initPageResult.locale}
      params={params}
      permissions={permissions}
      req={req}
      searchParams={searchParams}
      user={user}
      visibleEntities={initPageResult.visibleEntities}
    >
      <SetStepNav nav={[{ label: 'Connect a client' }]} />
      <main className="gateway-connect-view">
        <ConnectCard
          canAddPeople={Boolean(permissions?.collections?.users?.create)}
          model={req.frogbot.config.ai?.defaultModel ?? '<provider>/<model>'}
        />
      </main>
    </DefaultTemplate>
  );
}

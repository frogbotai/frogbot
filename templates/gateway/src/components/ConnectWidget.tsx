import type { WidgetServerProps } from 'frogbot';

import { ConnectCard } from './ConnectCard';

/** The dashboard's first card: where to point a client, which model to ask for, and a key. */
export function ConnectWidget({ permissions, req }: WidgetServerProps) {
  return (
    <ConnectCard
      canAddPeople={Boolean(permissions?.collections?.users?.create)}
      model={req.frogbot.config.ai?.defaultModel ?? '<provider>/<model>'}
    />
  );
}

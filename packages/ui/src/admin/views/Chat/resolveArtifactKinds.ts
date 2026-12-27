import type { BuiltChatComponents } from 'frogbot/internal';
import type { Payload } from 'payload';
import { getFromImportMap } from 'payload/shared';

import type { ArtifactKinds } from '../../../chat/artifacts/types.js';

/** The app's artifact components from `admin.components.chat.artifactKinds`, by kind. */
export function resolveArtifactKinds(payload: Payload): ArtifactKinds {
  const components = payload.config?.admin?.components as
    { chat?: BuiltChatComponents } | undefined;

  return Object.fromEntries(
    Object.entries(components?.chat?.artifactKinds ?? {}).flatMap(([kind, { Component }]) => {
      const component = getFromImportMap<ArtifactKinds[string] | undefined>({
        importMap: payload.importMap,
        PayloadComponent: Component,
        schemaPath: '',
      });

      return component ? [[kind, component]] : [];
    }),
  );
}

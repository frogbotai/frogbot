import { definePlugin, type FrogBotConfig, type Plugin } from 'frogbot';

import { MEDIA_CARD } from './image.js';
import { mediaTool } from './registry.js';

export { type GenerateImageTool, imageTools } from './image.js';
export type {
  GenerateImageInput,
  GenerateImageResult,
  ImageToolsOptions,
  MediaDestination,
  MediaFile,
  MediaReference,
  MediaToolsOptions,
  UploadSlug,
} from './types.js';

declare module 'frogbot' {
  interface RegisteredPlugins {
    'plugin-ai-media': Record<string, never>;
  }
}

function fail(message: string): never {
  throw new Error(`[plugin-ai-media] ${message}`);
}

type Admin = NonNullable<FrogBotConfig['admin']> & {
  dependencies?: Record<string, { path: string; type: 'component' }>;
};

function checkDestinations(config: FrogBotConfig): void {
  for (const agent of config.agents ?? []) {
    for (const tool of agent.tools ?? []) {
      const slug = mediaTool(tool)?.destination?.collection;
      if (!slug) continue;

      const collection = config.collections.find((entry) => entry.slug === slug);

      if (!collection) {
        fail(`agent "${agent.slug}" saves media to "${slug}", which isn't a collection.`);
      }

      if (!collection.upload && !collection.file) {
        fail(`agent "${agent.slug}" saves media to "${slug}", which isn't an upload collection.`);
      }
    }
  }
}

const aiMedia = definePlugin<Record<string, never>>({
  slug: 'plugin-ai-media',
  plugin: ({ config }) => {
    checkDestinations(config);

    const admin: Admin | undefined = config.admin;

    return {
      ...config,
      admin: {
        ...admin,
        dependencies: {
          ...admin?.dependencies,
          [MEDIA_CARD]: { path: MEDIA_CARD, type: 'component' as const },
        },
      },
    };
  },
});

/**
 * Image and video tools for agents. List it in `plugins` to register the tools' chat cards, then
 * list `imageTools(...)` in an agent's `tools`.
 */
export function aiMediaPlugin(): Plugin {
  return aiMedia({});
}

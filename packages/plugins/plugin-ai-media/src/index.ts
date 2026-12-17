import { definePlugin, type FrogBotConfig, type Plugin } from 'frogbot';

import { videoEndpoints } from './endpoints.js';
import { videoWorkflow } from './job.js';
import { mediaTool } from './registry.js';

export {
  chooseMedia,
  type ChooseMediaInput,
  type ChooseMediaOutput,
  mediaGallery,
  type MediaItem,
} from './gallery.js';
export { type GenerateImageTool, imageTools } from './image.js';
export type {
  GenerateImageInput,
  GenerateImageResult,
  GenerateVideoInput,
  GenerateVideoResult,
  ImageToolsOptions,
  MediaDestination,
  MediaFile,
  MediaReference,
  MediaToolsOptions,
  UploadSlug,
  VideoJob,
  VideoJobStatus,
  VideoToolsOptions,
} from './types.js';
export {
  cancelVideoTool,
  type GenerateVideoTool,
  generateVideoTool,
  type VideoJobTool,
  videoStatusTool,
  videoTools,
} from './video.js';

declare module 'frogbot' {
  interface RegisteredPlugins {
    'plugin-ai-media': Record<string, never>;
  }
}

function fail(message: string): never {
  throw new Error(`[plugin-ai-media] ${message}`);
}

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

    return {
      ...config,
      endpoints: [...(config.endpoints ?? []), ...videoEndpoints],
      jobs: {
        ...config.jobs,
        workflows: [...(config.jobs?.workflows ?? []), videoWorkflow()],
      },
    };
  },
});

/**
 * Image and video tools for agents. List it in `plugins`, which adds the video job and checks each
 * tool's destination when the config loads, then list `imageTools(...)` or `videoTools(...)` in an
 * agent's `tools`, and `mediaGallery` in its `artifacts` to let a person compare and pick.
 */
export function aiMediaPlugin(): Plugin {
  return aiMedia({});
}

import { definePlugin, type Field, type Plugin } from 'frogbot';
import { retentionTask } from 'frogbot/jobs';

import { createCapturesCollection } from './collection.js';
import { exportCapturesCommand } from './commands/exportCaptures.js';
import { exportTrainingDataCommand } from './commands/exportTrainingData.js';
import { createCaptureHooks } from './hooks.js';
import { filesystemCaptureStorage } from './storage/filesystem.js';
import type { AICapturePluginOptions, CaptureStorage } from './types.js';

export { decodeCapture, encodeCapture } from './blob.js';
export { filesystemCaptureStorage } from './storage/filesystem.js';
export { exportTrainingData } from './training/exportTrainingData.js';
export type {
  ReadTrainingDataOptions,
  TrainingDataDocument,
  TrainingDataRecord,
} from './training/types.js';
export type { AICapturePluginOptions, CaptureRecord, CaptureStorage } from './types.js';

type CaptureResolvedOptions = AICapturePluginOptions &
  Required<Pick<AICapturePluginOptions, 'maxBodyBytes' | 'sampleRate'>> & {
    collectionSlug: string;
    storage: CaptureStorage;
  };

declare module 'frogbot' {
  interface RegisteredPlugins {
    'plugin-ai-capture': CaptureResolvedOptions;
  }
}

function validateRate(value: number, name: string): void {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(`[plugin-ai-capture] ${name} must be between 0 and 1.`);
  }
}

const aiCapture = definePlugin<CaptureResolvedOptions>({
  slug: 'plugin-ai-capture',
  order: 10,
  plugin: ({ config, options, plugins }) => {
    if (!config.ai) throw new Error('[plugin-ai-capture] AI configuration is required.');

    const { collectionSlug, storage } = options;
    const hooks = createCaptureHooks({
      enabled: options.enabled ?? false,
      sampleRate: options.sampleRate,
      maxBodyBytes: options.maxBodyBytes,
      collectionSlug,
      storage,
    });

    const captureFields: Field[] = [
      {
        name: 'capture',
        type: 'select',
        defaultValue: 'inherit',
        options: ['inherit', 'enabled', 'disabled'],
      },
      { name: 'captureSampleRate', type: 'number', min: 0, max: 1 },
    ];

    const apiKeysSlug = plugins['plugin-api-keys']?.options?.collectionSlug;

    const collections = config.collections.map((collection) =>
      collection.slug === apiKeysSlug
        ? { ...collection, fields: [...collection.fields, ...captureFields] }
        : collection,
    );

    const { retention } = options;
    const prune = retention
      ? [retentionTask({ collection: collectionSlug, dateField: 'requestedAt', retention })]
      : [];

    return {
      ...config,
      cli: {
        ...config.cli,
        commands: {
          ...config.cli?.commands,
          'export:captures': exportCapturesCommand({ collectionSlug, storage }),
          'export:training-data': exportTrainingDataCommand,
        },
      },
      collections: [
        ...collections,
        createCapturesCollection({
          slug: collectionSlug,
          overrides: options.overrides ?? {},
          storage,
        }),
      ],
      jobs: { ...config.jobs, tasks: [...(config.jobs?.tasks ?? []), ...prune] },
      ai: {
        ...config.ai,
        hooks: {
          ...config.ai.hooks,
          beforeOperation: [
            ...(config.ai.hooks?.beforeOperation ?? []),
            ...(hooks.beforeOperation ?? []),
          ],
          beforeUpstream: [
            ...(hooks.beforeUpstream ?? []),
            ...(config.ai.hooks?.beforeUpstream ?? []),
          ],
          afterUpstream: [
            ...(config.ai.hooks?.afterUpstream ?? []),
            ...(hooks.afterUpstream ?? []),
          ],
          afterError: [...(config.ai.hooks?.afterError ?? []), ...(hooks.afterError ?? [])],
        },
      },
    };
  },
});

export function aiCapturePlugin(options: AICapturePluginOptions = {}): Plugin {
  const sampleRate = options.sampleRate ?? 1;
  const maxBodyBytes = options.maxBodyBytes ?? 10 * 1024 * 1024;
  validateRate(sampleRate, 'sampleRate');
  if (!Number.isInteger(maxBodyBytes) || maxBodyBytes < 1) {
    throw new Error('[plugin-ai-capture] maxBodyBytes must be a positive integer.');
  }

  return aiCapture({
    ...options,
    collectionSlug: options.overrides?.slug ?? 'ai-captures',
    sampleRate,
    maxBodyBytes,
    storage: options.storage ?? filesystemCaptureStorage(options.storageRoot),
  });
}

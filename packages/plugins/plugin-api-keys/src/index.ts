import {
  type CollectionOverrides,
  definePlugin,
  type FrogBotConfig,
  type FrogBotRequest,
  type Plugin,
  resolveUserSlug,
} from 'frogbot';
import { cascadeDelete } from 'frogbot/internal';

import { createApiKeysCollection } from './collection.js';
import { requestKey } from './server/services.js';
import { apiKeyMeHook, createApiKeyStrategy, refuseRejectedApiKey } from './strategy.js';

export { apiKeyError } from './errors.js';
export type {
  MintApiKeyOptions,
  RevokeApiKeyOptions,
  RotateApiKeyOptions,
} from './server/services.js';
export { mintApiKey, revokeApiKey, rotateApiKey } from './server/services.js';
export type { ApiKeyHeaderOptions, ApiKeyTokenOptions } from './server/token.js';
export {
  createApiKeyToken,
  extractApiKeyToken,
  getApiKeyPrefix,
  hashApiKeyToken,
} from './server/token.js';
export { apiKeyChallenge, apiKeyRefusal, isApiKeyStrategy } from './strategy.js';

export type ApiKeysPluginOptions = {
  /** Collection whose people own keys. Default: the app's only auth collection, or `admin.user`. */
  authCollection?: string;
  tokenPrefix?: string;
  headerNames?: string[];
  overrides?: CollectionOverrides;
  canRevokeAnyKey?: (req: FrogBotRequest) => boolean | Promise<boolean>;
};

/** `apiKeysPlugin` options with the token and collection defaults filled, read by other plugins through `plugins['plugin-api-keys']`. */
export type ApiKeysResolvedOptions = ApiKeysPluginOptions &
  Required<Pick<ApiKeysPluginOptions, 'headerNames' | 'tokenPrefix'>> & {
    collectionSlug: string;
  };

declare module 'frogbot' {
  interface RegisteredPlugins {
    'plugin-api-keys': ApiKeysResolvedOptions;
  }
}

type PayloadPlugin = NonNullable<FrogBotConfig['_payloadPlugins']>[number];

const refuseOnEveryCollection: PayloadPlugin = Object.assign(
  (config: Parameters<PayloadPlugin>[0]) => ({
    ...config,
    collections: config.collections?.map((item) => ({
      ...item,
      hooks: {
        ...item.hooks,
        beforeOperation: [refuseRejectedApiKey, ...(item.hooks?.beforeOperation ?? [])],
      },
    })),
  }),
  { order: Number.MAX_SAFE_INTEGER },
);

const apiKeys = definePlugin<ApiKeysResolvedOptions>({
  slug: 'plugin-api-keys',
  plugin: ({ config, options }) => {
    const { collectionSlug, headerNames, tokenPrefix } = options;
    const authCollection = options.authCollection ?? resolveUserSlug(config);
    const auth = config.collections.find((collection) => collection.slug === authCollection);
    if (!auth || auth.auth === undefined || auth.auth === false) {
      throw new Error(
        `[plugin-api-keys] Auth collection '${authCollection}' must exist and have auth enabled.`,
      );
    }

    if (config.collections.some((collection) => collection.slug === collectionSlug)) {
      throw new Error(`[plugin-api-keys] Collection slug '${collectionSlug}' already exists.`);
    }

    const usageLog = config.ai
      ? (config.collections.find((item) => item.usageLog === true) ?? {
          slug: 'usage-logs',
          usageLog: true,
          fields: [],
        })
      : undefined;

    const collection = createApiKeysCollection({
      authCollection,
      collectionSlug,
      tokenPrefix,
      usageCollection: usageLog?.slug,
      canRevokeAnyKey: options.canRevokeAnyKey,
      overrides: options.overrides ?? {},
    });

    const strategy = createApiKeyStrategy({
      authCollection,
      collectionSlug,
      headerNames,
      tokenPrefix,
    });

    const usageField = {
      name: 'apiKey',
      type: 'relationship' as const,
      relationTo: collectionSlug,
      index: true,
    };

    const collections = config.collections.map((item) => {
      let next = item;
      if (item.slug === authCollection) {
        const authConfig = typeof next.auth === 'object' ? next.auth : {};

        next = cascadeDelete(
          {
            ...next,
            auth: { ...authConfig, strategies: [...(authConfig.strategies ?? []), strategy] },
            hooks: { ...next.hooks, me: [...(next.hooks?.me ?? []), apiKeyMeHook] },
          },
          { collection: collectionSlug, field: 'owner' },
        );
      }

      if (item === usageLog) next = { ...next, fields: [...next.fields, usageField] };

      return next;
    });

    return {
      ...config,
      collections: [
        ...collections,
        collection,
        ...(usageLog && !config.collections.includes(usageLog)
          ? [{ ...usageLog, fields: [usageField] }]
          : []),
      ],
      _payloadPlugins: [...(config._payloadPlugins ?? []), refuseOnEveryCollection],
      ...(config.ai && {
        ai: {
          ...config.ai,
          hooks: {
            ...config.ai.hooks,
            beforeOperation: [
              ...(config.ai.hooks?.beforeOperation ?? []),
              ({ req, context }) => {
                const apiKey = req ? requestKey(req) : null;

                if (apiKey !== null) context.usageFields = { apiKey };
              },
            ],
          },
        },
      }),
    };
  },
});

export function apiKeysPlugin(options: ApiKeysPluginOptions = {}): Plugin {
  return apiKeys({
    ...options,
    collectionSlug: options.overrides?.slug ?? 'api-keys',
    headerNames: options.headerNames ?? ['x-api-key'],
    tokenPrefix: options.tokenPrefix ?? 'fb',
  });
}

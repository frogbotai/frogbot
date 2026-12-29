import type { SanitizedConfig } from 'payload';

import { fromPayloadBlocks } from '../seams/config.js';
import type { FrogBotSanitizedConfig } from './sanitized.js';
import type { FrogBotConfig } from './types.js';

type RootValues = Pick<FrogBotSanitizedConfig, 'blocks' | 'cookiePrefix' | 'routes' | 'serverURL'>;

/** The root defaults. `buildPayloadConfig` hands them to Payload, so they hold before and after the build. */
export function rootDefaults(config: FrogBotConfig): Omit<RootValues, 'blocks'> {
  return {
    cookiePrefix: config.cookiePrefix ?? 'frogbot',
    routes: {
      admin: config.routes?.admin ?? '/',
      api: config.routes?.api ?? '/api',
      graphQL: config.routes?.graphQL ?? '/graphql',
      graphQLPlayground: config.routes?.graphQLPlayground ?? '/graphql-playground',
    },
    serverURL: config.serverURL ?? '',
  };
}

/** The root values before Payload has built the config. */
export function configRootValues(config: FrogBotConfig): RootValues {
  return { blocks: [], ...rootDefaults(config) };
}

/** The root values Payload holds once it has built the config. */
export function builtRootValues(built: SanitizedConfig): RootValues {
  return {
    blocks: fromPayloadBlocks(built.blocks ?? []),
    cookiePrefix: built.cookiePrefix,
    routes: built.routes,
    serverURL: built.serverURL ?? '',
  };
}

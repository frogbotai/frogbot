import { nestedDocsPlugin as payloadNestedDocsPlugin } from '@payloadcms/plugin-nested-docs';
import type { NestedDocsPluginConfig } from '@payloadcms/plugin-nested-docs/types';
import { definePlugin } from 'frogbot';
import { wrapPayloadPlugin } from 'frogbot/internal';

import { hasWriteHooks } from './hasWriteHooks.js';
import { resaveStaleChildren } from './resaveStaleChildren.js';

export type NestedDocsPluginOptions = NestedDocsPluginConfig;

declare module 'frogbot' {
  interface RegisteredPlugins {
    'plugin-nested-docs': NestedDocsPluginOptions;
  }
}

export const nestedDocsPlugin = definePlugin<NestedDocsPluginOptions>({
  slug: 'plugin-nested-docs',
  plugin: ({ config, options }) =>
    wrapPayloadPlugin(async (payloadConfig) => {
      const withoutWriteHooks = new Set(
        payloadConfig.collections
          ?.filter((collection) => !hasWriteHooks({ collection, config: payloadConfig }))
          .map(({ slug }) => slug),
      );

      const result = await payloadNestedDocsPlugin(options)(payloadConfig);

      return {
        ...result,
        collections: result.collections?.map((collection) => {
          if (!options.collections.includes(collection.slug)) return collection;
          if (!withoutWriteHooks.has(collection.slug)) return collection;

          const [resaveChildren, ...afterChange] = collection.hooks?.afterChange ?? [];

          return {
            ...collection,
            hooks: {
              ...collection.hooks,
              afterChange: [resaveStaleChildren({ options, resaveChildren }), ...afterChange],
            },
          };
        }),
      };
    })(config),
});

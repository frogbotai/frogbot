import {
  type CollectionConfig,
  type CollectionOverrides,
  definePlugin,
  flattenTopLevelFields,
  getConfiguredModelIds,
  resolveUserSlug,
} from 'frogbot';

import { createPolicyAccess } from './access.js';
import { createSpendCounters, type Period, periodIn, withSpendCounter } from './counters.js';
import { createPolicyFields, mergePolicyFields } from './fields.js';
import { createPolicyHooks } from './hooks.js';
import { createKeyLimitFields, keyLimitsCreateFields, withKeyLimits } from './keys.js';
import { createResetTask } from './reset.js';

export type AIPolicyPluginOptions = {
  /** Auth collection that gets the policy fields. Default: the app's only auth collection, or `admin.user`. */
  authCollection?: string;
  /**
   * IANA time zone whose calendar months spend counts in, such as `America/New_York`. Budgets start
   * over at local midnight on the 1st. Default: `UTC`.
   */
  timeZone?: string;
  /**
   * Changes to the hidden `plugin-ai-policy-spend` collection, which counts each person's and key's
   * spend this month. By default whoever can read a person or key reads its counter.
   */
  spendOverrides?: Omit<CollectionOverrides, 'slug'>;
};

declare module 'frogbot' {
  interface RegisteredPlugins {
    'plugin-ai-policy': AIPolicyPluginOptions;
  }
}

function resolvePeriod(timeZone: unknown): Period {
  if (timeZone !== undefined && typeof timeZone !== 'string') {
    throw new Error('[plugin-ai-policy] timeZone must be an IANA time zone name, such as "UTC".');
  }

  try {
    return periodIn(timeZone);
  } catch {
    throw new Error(
      `[plugin-ai-policy] Unknown timeZone "${String(timeZone)}": use an IANA time zone name, such as "America/New_York".`,
    );
  }
}

function ownerCollection(keys: CollectionConfig) {
  const owner = flattenTopLevelFields(keys.fields).find(
    (field) => 'name' in field && field.name === 'owner',
  );

  return owner && 'relationTo' in owner ? owner.relationTo : undefined;
}

/**
 * Adds per-user model allowlists, monthly budgets and spend counters to the auth collection,
 * enforced through `ai.access` and AI hooks. With `apiKeysPlugin()` on the same auth collection,
 * each API key also gets a model list and monthly cap that narrow its owner's.
 */
export const aiPolicyPlugin = definePlugin<AIPolicyPluginOptions | undefined>({
  slug: 'plugin-ai-policy',
  order: 10,
  plugin: ({ config, options = {}, plugins }) => {
    if (!config.ai) throw new Error('[plugin-ai-policy] AI configuration is required.');

    const authCollection = options.authCollection ?? resolveUserSlug(config);
    const period = resolvePeriod(options.timeZone);
    const models = getConfiguredModelIds(config.ai);
    const fields = createPolicyFields(models);
    const keys = config.collections.find(
      ({ slug }) => slug === plugins['plugin-api-keys']?.options?.collectionSlug,
    );

    const keysCollection = keys && ownerCollection(keys) === authCollection ? keys.slug : undefined;

    const hooks = createPolicyHooks({ authCollection, keysCollection, period });
    const auth = config.collections.find(({ slug }) => slug === authCollection);
    const titleField = auth ? auth.admin?.useAsTitle : 'name';
    const keyFields = keysCollection
      ? createKeyLimitFields({ authCollection, titleField, models })
      : [];

    const fallback: CollectionConfig = withSpendCounter(
      {
        slug: authCollection,
        authorship: false,
        custom: { frogbot: { internal: true } },
        admin: { icon: 'people', useAsTitle: 'name' },
        auth: { tokenExpiration: 7200 },
        fields: [{ name: 'name', type: 'text' }, ...fields],
      },
      'user',
      period,
    );

    return {
      ...config,
      ai: {
        ...config.ai,
        access: createPolicyAccess({ access: config.ai.access, authCollection, keysCollection }),
        hooks: {
          ...config.ai.hooks,
          beforeOperation: [hooks.beforeOperation, ...(config.ai.hooks?.beforeOperation ?? [])],
          afterOperation: [...(config.ai.hooks?.afterOperation ?? []), hooks.afterOperation],
        },
      },
      collections: [
        ...config.collections.map((collection) => {
          if (collection.slug === authCollection) {
            return withSpendCounter(
              { ...collection, fields: mergePolicyFields(collection.fields, fields) },
              'user',
              period,
            );
          }

          if (collection.slug === keysCollection) {
            return withSpendCounter(
              withKeyLimits(collection, keyFields, { models, titleField }),
              'apiKey',
              period,
            );
          }

          return collection;
        }),
        ...(auth ? [] : [fallback]),
        createSpendCounters({
          authCollection,
          keysCollection,
          overrides: options.spendOverrides ?? {},
        }),
      ],
      ...(keysCollection && {
        admin: {
          ...config.admin,
          dependencies: {
            ...config.admin?.dependencies,
            [keyLimitsCreateFields]: { path: keyLimitsCreateFields, type: 'component' as const },
          },
        },
      }),
      jobs: {
        ...config.jobs,
        tasks: [...(config.jobs?.tasks ?? []), createResetTask(period)],
      },
    };
  },
});

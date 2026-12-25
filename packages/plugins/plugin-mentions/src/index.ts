import {
  type CollectionConfig,
  definePlugin,
  type Field,
  type FrogBotConfig,
  type Plugin,
} from 'frogbot';

import { settleTask } from './agents/answer.js';
import { withAnswerField } from './agents/answerField.js';
import { wakeTask } from './agents/run.js';
import { backfillTask, mentionsCustomKey } from './backfill.js';
import { createMentionsCollection, defaultMentionsSlug } from './collection.js';
import { MENTIONED_IN } from './fields/mentionedIn.js';
import { deleteMentions, indexMentions } from './indexing/hooks.js';
import { hasRichText } from './indexing/scan.js';
import type { MentionsConfig, MentionsPluginOptions } from './types.js';

export { mentionedInField, type MentionedInFieldOptions } from './fields/mentionedIn.js';
export type { MentionsCollectionOverrides, MentionsPluginOptions } from './types.js';

declare module 'frogbot' {
  interface RegisteredPlugins {
    'plugin-mentions': MentionsPluginOptions;
  }
}

const COMMENTS_KEY = 'plugin-comments';

function isInternal(collection: CollectionConfig): boolean {
  const custom = collection.custom as { frogbot?: { internal?: boolean } } | undefined;

  return Boolean(custom?.frogbot?.internal);
}

function pointJoins(fields: readonly Field[], slug: string): Field[] {
  return fields.map((field): Field => {
    const custom = (field as { custom?: Record<string, unknown> }).custom;

    if (field.type === 'join' && custom?.[MENTIONED_IN]) return { ...field, collection: slug };
    if (field.type === 'tabs') {
      return {
        ...field,
        tabs: field.tabs.map((tab) => ({ ...tab, fields: pointJoins(tab.fields, slug) })),
      };
    }

    if ('fields' in field && Array.isArray(field.fields)) {
      return { ...field, fields: pointJoins(field.fields, slug) };
    }

    return field;
  });
}

function withHooks(collection: CollectionConfig, config: MentionsConfig): CollectionConfig {
  const source =
    config.sources.includes(collection.slug) || collection.slug === config.commentsSlug;

  const target = config.targets.includes(collection.slug);

  if (!source && !target) return collection;

  return {
    ...collection,
    hooks: {
      ...collection.hooks,
      afterChange: [
        ...(collection.hooks?.afterChange ?? []),
        ...(source ? [indexMentions(config)] : []),
      ],
      beforeDelete: [...(collection.hooks?.beforeDelete ?? []), deleteMentions(config)],
    },
  };
}

const mentions = definePlugin<MentionsPluginOptions>({
  slug: 'plugin-mentions',
  order: 96,
  plugin: ({ config, options }) => {
    const slug = options.overrides?.slug ?? defaultMentionsSlug;

    if (config.collections.some((collection) => collection.slug === slug)) {
      throw new Error(`[plugin-mentions] Collection slug '${slug}' already exists.`);
    }

    const comments = (config.custom as Record<string, unknown> | undefined)?.[COMMENTS_KEY] as
      { bodies: Record<string, string>; commentsSlug: string } | undefined;

    const app = config.collections.filter((collection) => !isInternal(collection));
    const sources = [
      ...new Set([
        ...app.filter((collection) => hasRichText(collection.fields)).map(({ slug }) => slug),
        ...Object.keys(comments?.bodies ?? {}),
      ]),
    ];

    const custom: MentionsConfig = {
      ...(comments ? { commentsSlug: comments.commentsSlug } : {}),
      localized: Boolean(config.localization),
      slug,
      sources,
      targets: app.map((collection) => collection.slug),
    };

    if (!sources.length) {
      throw new Error('[plugin-mentions] No collection has a rich text field to index.');
    }

    const agents = Boolean(config.agents?.length);

    return {
      ...config,
      collections: [
        ...config.collections.map((collection) => {
          const hooked = withHooks(
            { ...collection, fields: pointJoins(collection.fields, slug) },
            custom,
          );

          return agents && collection.slug === custom.commentsSlug
            ? withAnswerField(hooked)
            : hooked;
        }),
        createMentionsCollection({
          commentsSlug: custom.commentsSlug,
          overrides: options.overrides ?? {},
          sources,
          targets: custom.targets,
        }),
      ],
      custom: { ...config.custom, [mentionsCustomKey]: custom },
      jobs: {
        ...config.jobs,
        tasks: [
          ...(config.jobs?.tasks ?? []),
          backfillTask(),
          ...(agents ? [wakeTask(custom), settleTask(custom)] : []),
        ],
      },
    } satisfies FrogBotConfig;
  },
});

/**
 * Two-way mentions. Indexes the `@` chips in every rich text field that lists `MentionFeature`,
 * so `mentionedInField()` can show where a record is mentioned, and notifies the people a save
 * newly mentions. An agent chip starts a chat turn with that agent as the person who saved; in a
 * comment, the answer also lands in the thread. Adds a `mentions` collection; adds no editor
 * feature on its own.
 */
export function mentionsPlugin(options: MentionsPluginOptions = {}): Plugin {
  if (options.overrides?.slug === '') {
    throw new Error('[plugin-mentions] overrides.slug cannot be empty.');
  }

  return mentions(options);
}

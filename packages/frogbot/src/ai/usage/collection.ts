import { resolveUserSlug } from '../../chat/resolveUserSlug.js';
import { resolveMarkedCollection } from '../../collections/config/resolveMarkedCollection.js';
import type { CollectionAccess } from '../../collections/config/types.js';
import type { CollectionConfig } from '../../collections/config/types.js';
import type { FrogBotConfig } from '../../config/types.js';
import { moneyField } from '../../fields/baseFields/money/index.js';

export const USAGE_LOGS_SLUG = 'usage-logs';

type UsageCollectionProps = {
  userSlug: string;
  chatsSlug?: string;
  access?: CollectionAccess;
};

export function defaultUsageCollection({
  userSlug,
  chatsSlug,
  access,
}: UsageCollectionProps): CollectionConfig {
  return {
    slug: USAGE_LOGS_SLUG,
    versions: false,
    authorship: false,
    custom: { frogbot: { internal: true } },
    admin: {
      icon: 'ai-search',
      views: [
        {
          type: 'list',
          defaultFields: ['model', 'operation', 'user', 'costUSD', 'requestedAt'],
        },
      ],
    },
    access: {
      create: () => false,
      read: ({ req }) => Boolean(req.user),
      update: () => false,
      delete: () => false,
      ...access,
    },
    fields: [
      { name: 'user', type: 'relationship', relationTo: userSlug, index: true },
      ...(chatsSlug
        ? [
            {
              name: 'chat',
              type: 'relationship' as const,
              relationTo: chatsSlug,
              index: true,
            },
          ]
        : []),
      { name: 'requestId', type: 'text', required: true, index: true },
      { name: 'runId', type: 'text', index: true },
      { name: 'model', type: 'text', required: true, index: true },
      {
        name: 'operation',
        type: 'select',
        required: true,
        options: [
          'chat.completions',
          'messages',
          'responses',
          'embeddings',
          'images',
          'speech',
          'transcriptions',
          'videos',
          'rerank',
          'evaluate',
        ],
      },
      { name: 'inputTokens', type: 'number', defaultValue: 0, required: true },
      { name: 'outputTokens', type: 'number', defaultValue: 0, required: true },
      { name: 'cachedInputTokens', type: 'number' },
      { name: 'cacheWriteTokens', type: 'number' },
      { name: 'reasoningTokens', type: 'number' },
      { name: 'totalTokens', type: 'number', defaultValue: 0, required: true },
      { name: 'audioSeconds', type: 'number' },
      moneyField({ name: 'costUSD', label: 'Cost (USD)', defaultValue: 0, required: true }),
      { name: 'finishReason', type: 'text' },
      {
        name: 'clientUserId',
        type: 'text',
        maxLength: 256,
        index: true,
        admin: {
          description: 'The end-user ID the client sent, such as Claude Code’s metadata.user_id.',
        },
      },
      { name: 'requestedAt', type: 'date', required: true, index: true },
    ],
  };
}

export function resolveUsageCollection(
  config: FrogBotConfig,
  chatsSlug?: string,
): { collections: CollectionConfig[]; slug: string } {
  if (!config.ai) {
    return { collections: config.collections, slug: USAGE_LOGS_SLUG };
  }

  const marked = config.collections.filter((collection) => collection.usageLog === true);
  if (marked.length > 1) {
    throw new Error(
      `[frogbot] Multiple collections marked \`usageLog: true\` (${marked.map((collection) => collection.slug).join(', ')}). Mark exactly one.`,
    );
  }

  const existing = marked[0];
  const slug = existing?.slug ?? USAGE_LOGS_SLUG;
  const base = defaultUsageCollection({
    userSlug: resolveUserSlug(config),
    chatsSlug,
  });

  const collections = resolveMarkedCollection({
    collectionLabel: 'AI usage-log',
    collections: config.collections,
    defaultCollection: base,
    existing,
    feature: 'AI usage tracking',
    marker: 'usageLog',
    reservedFields: base.fields
      .map((field) => ('name' in field ? field.name : undefined))
      .filter((name): name is string => !!name),
  });

  return { collections, slug };
}

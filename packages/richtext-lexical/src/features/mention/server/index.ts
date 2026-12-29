import type { AgentSlug, CollectionSlug } from 'frogbot';
import { avatarSelect } from 'frogbot/fields';
import type { SanitizedConfig } from 'payload';

import { createServerFeature } from '../../../utilities/createServerFeature.js';
import { createNode } from '../../typeUtilities.js';
import { MentionNode } from '../node.js';
import {
  type MentionCollection,
  type MentionFeatureClientProps,
  recordLabel,
  type SerializedMentionNode,
} from '../shared.js';
import { fillChips } from './fillChips.js';
import { lookup, track } from './lookup.js';

/** Options for `MentionFeature()`. */
export type MentionFeatureProps = {
  /**
   * The collections `@` searches: one slug or a list. Default: `admin.user`, else the only auth
   * collection, as before.
   */
  relationTo?: CollectionSlug | CollectionSlug[];
  /** Agents `@` lists, first, to the people who may use them. Default: none. */
  agents?: AgentSlug[];
};

function pluralLabel(collection: SanitizedConfig['collections'][number]): string {
  const plural: unknown = collection.labels?.plural;

  if (typeof plural === 'string') return plural;

  if (plural && typeof plural === 'object') {
    const first = (plural as Record<string, unknown>).en ?? Object.values(plural)[0];

    if (typeof first === 'string') return first;
  }

  return collection.slug;
}

function collectionsOf(
  config: SanitizedConfig,
  relationTo: MentionFeatureProps['relationTo'],
): MentionCollection[] {
  const fallback =
    config.admin?.user ?? config.collections.find((collection) => collection.auth)?.slug ?? 'users';

  const slugs = relationTo === undefined ? [fallback] : [relationTo].flat();

  if (!slugs.length) {
    throw new Error('[MentionFeature] `relationTo` needs at least one collection.');
  }

  return [...new Set<string>(slugs)].map((slug) => {
    const collection = config.collections.find((candidate) => candidate.slug === slug);

    if (!collection) throw new Error(`[MentionFeature] Collection '${slug}' does not exist.`);

    const auth = Boolean(collection.auth);
    const title = collection.admin?.useAsTitle;

    return {
      auth,
      avatarFields: auth ? avatarSelect(collection.fields) : [],
      label: pluralLabel(collection),
      slug,
      titleField: title && title !== 'id' ? title : auth ? 'email' : 'id',
    };
  });
}

function hasValue(node: SerializedMentionNode): boolean {
  return typeof node.value === 'number' || (typeof node.value === 'string' && node.value !== '');
}

/**
 * Mentions in any rich text field. Typing `@` lists the agents the signed-in user may use, then
 * the records they may read in each `relationTo` collection, and picking one inserts a chip that
 * stores its id and name: `@Sam`. Reads show each record's current name, looked up with the
 * reader's access, and "No access" for one the reader can't read.
 */
export const MentionFeature = createServerFeature<
  MentionFeatureProps,
  MentionFeatureClientProps,
  MentionFeatureClientProps
>({
  feature: ({ config, props }) => {
    const collections = collectionsOf(config, props?.relationTo);
    const agents = [...new Set<string>(props?.agents ?? [])];
    const bySlug = new Map(collections.map((collection) => [collection.slug, collection]));
    const defaultLocale = config.localization ? config.localization.defaultLocale : undefined;

    const clientProps: MentionFeatureClientProps = {
      agents,
      api: `${config.serverURL ?? ''}${config.routes?.api ?? '/api'}`,
      avatar: config.admin?.avatar === 'gravatar' ? 'gravatar' : 'default',
      collections,
    };

    return {
      ClientFeature: '@frogbotai/richtext-lexical/client#MentionFeatureClient',
      clientFeatureProps: clientProps,
      hooks: {
        beforeChange: [
          ({ previousValue, value }) => {
            fillChips({ previousValue, value });

            return value;
          },
        ],
      },
      nodes: [
        createNode<MentionNode, SerializedMentionNode>({
          hooks: {
            afterRead: [
              ({ currentDepth, node, overrideAccess, populationPromises, req }) => {
                const collection =
                  node.kind === 'agent' ? undefined : bySlug.get(node.relationTo ?? '');

                if (!collection || !hasValue(node)) return node;

                if (!overrideAccess) node.label = '';

                populationPromises.push(
                  track(
                    node,
                    lookup({
                      collection,
                      currentDepth: currentDepth + 1,
                      defaultLocale,
                      id: node.value,
                      overrideAccess: Boolean(overrideAccess),
                      req,
                    }).then((doc) => {
                      if (doc) node.label = recordLabel(doc, collection.titleField);
                    }),
                  ),
                );

                return node;
              },
            ],
          },
          node: MentionNode,
          validations: [
            ({ node }) => {
              if (!hasValue(node)) return 'A mention must name a record or an agent.';

              if (node.kind === 'agent') {
                return agents.includes(String(node.value))
                  ? true
                  : `Agent '${String(node.value)}' can't be mentioned here.`;
              }

              return bySlug.has(node.relationTo ?? '')
                ? true
                : `Collection '${String(node.relationTo)}' can't be mentioned here.`;
            },
          ],
        }),
      ],
      sanitizedServerFeatureProps: clientProps,
    };
  },
  key: 'mention',
});

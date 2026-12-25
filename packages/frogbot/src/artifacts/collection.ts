import { randomUUID } from 'node:crypto';

import { ValidationError } from 'payload';

import { canWriteChat } from '../chat/access/canWriteChat.js';
import { CHAT_ASSETS_SLUG, readableChats, scopeWhere } from '../chat/collections/assets.js';
import { keepDetachedAssets } from '../chat/deleteChatAssets.js';
import type { ChatDocument } from '../chat/findChat.js';
import type {
  Access,
  CollectionBeforeDeleteHook,
  CollectionConfig,
  DocID,
} from '../collections/config/types.js';
import type { FrogBotConfig } from '../config/types.js';
import { frogbotError } from '../errors/catalog.js';
import { toPayloadRequest } from '../seams/request.js';
import type { FrogBotRequest } from '../types/request.js';
import { reviewSuggestionEndpoint } from './review.js';
import { followSuggestions, type TextChange } from './suggestions.js';
import type {
  AnyArtifactKind,
  ArtifactAuthor,
  ArtifactDocument,
  ArtifactSuggestion,
} from './types.js';

export const CHAT_ARTIFACTS_SLUG = 'frogbot-chat-artifacts';

/** Set on `req.context` when detaching an artifact from a deleted chat so `beforeChange` allows `chat: null`. */
export const ARTIFACT_DETACH_CHAT_CONTEXT_KEY = 'frogbotArtifactDetachChat';

const ARTIFACT_HOOKS_KEY = '__frogbotChatArtifactsHooks';

export type ArtifactsCollectionTransform = (
  collection: CollectionConfig,
  context: { chatsSlug: string; kinds: readonly AnyArtifactKind[] },
) => CollectionConfig;

export type ChatArtifactsHook = {
  transform?: ArtifactsCollectionTransform;
  beforeChatDelete?: CollectionBeforeDeleteHook;
};

/** Registers a plugin hook to extend `frogbot-chat-artifacts` and run before chat deletion cascades. */
export function withChatArtifactsHook(
  config: FrogBotConfig,
  hook: ChatArtifactsHook,
): FrogBotConfig {
  const custom = (config.custom ?? {}) as Record<string, unknown>;
  const existing = Array.isArray(custom[ARTIFACT_HOOKS_KEY])
    ? (custom[ARTIFACT_HOOKS_KEY] as ChatArtifactsHook[])
    : [];

  return {
    ...config,
    custom: {
      ...custom,
      [ARTIFACT_HOOKS_KEY]: [...existing, hook],
    },
  };
}

export function getChatArtifactsHooks(config: FrogBotConfig): readonly ChatArtifactsHook[] {
  const custom = config.custom as Record<string, unknown> | undefined;
  const hooks = custom?.[ARTIFACT_HOOKS_KEY];

  return Array.isArray(hooks) ? (hooks as ChatArtifactsHook[]) : [];
}

/**
 * Set on a write's `context`, to the run's chat id, to save it as the agent's. Core's artifact
 * tools set it on each write, and every agent run sets it on its request (`null` without a chat),
 * so whatever a run's tools do counts as the agent's. An anonymous run may write artifacts only in
 * that chat.
 */
export const ARTIFACT_AGENT_CONTEXT_KEY = 'frogbotArtifactAgent';

/**
 * Where `beforeChange` lists the revisions that saves on this request build on. Each save's
 * database write then claims its revision atomically, after validation: see
 * `withArtifactRevisionClaims`. A list, because an agent's parallel tool calls share a request.
 */
export const ARTIFACT_CLAIM_CONTEXT_KEY = 'frogbotArtifactClaim';

/** The revision a save builds on, and the stored fields to put back if the write fails. */
export type ArtifactClaim = {
  id: DocID;
  base: number;
  original: Pick<ArtifactDocument, 'content' | 'updatedBy'> & {
    title: string | null;
    suggestions: ArtifactSuggestion[];
  };
};

/** A person's saves within this long of their version's start update that version. */
export const PERSON_VERSION_WINDOW_MS = 60_000;

export const ARTIFACT_MAX_VERSIONS = 100;

export type DefaultChatArtifactsCollectionProps = {
  chatsSlug: string;
  kinds: readonly AnyArtifactKind[];
};

type ArtifactVersion = {
  id: DocID;
  createdAt: string;
  latest?: boolean;
  version: Partial<ArtifactDocument>;
};

function relationId(value: unknown): DocID | undefined {
  if (typeof value === 'object' && value !== null && 'id' in value) return value.id as DocID;

  return typeof value === 'string' || typeof value === 'number' ? value : undefined;
}

async function writableChat({
  req,
  chatsSlug,
  chatId,
}: {
  req: FrogBotRequest;
  chatsSlug: string;
  chatId: DocID | undefined;
}): Promise<boolean> {
  if (chatId === undefined) return false;

  const chat = (await req.frogbot
    .findByID({ collection: chatsSlug, id: chatId, depth: 0, req, overrideAccess: true })
    .catch(() => undefined)) as ChatDocument | undefined;

  if (!chat) return false;

  if (
    !req.user &&
    !chat.channelKey &&
    String(req.context[ARTIFACT_AGENT_CONTEXT_KEY]) !== String(chatId)
  ) {
    return false;
  }

  return canWriteChat({ req, chat });
}

async function existingAssets(
  value: unknown,
  { req }: { req: FrogBotRequest },
): Promise<true | string> {
  if (!Array.isArray(value) || value.length === 0) return true;

  const ids = value.map(relationId);
  const unique = new Set(ids.map(String));
  const message = 'Each asset must be an uploaded chat file.';

  if (ids.includes(undefined)) return message;

  const found = await toPayloadRequest(req)
    .payload.count({
      collection: CHAT_ASSETS_SLUG,
      where: { id: { in: [...unique] } },
      overrideAccess: true,
      req: toPayloadRequest(req),
    })
    .then(({ totalDocs }) => totalDocs)
    .catch(() => 0);

  return found === unique.size || message;
}

/** The `artifact.version-conflict` error, carrying the stored artifact's revision and content. */
export function versionConflict(artifact: ArtifactDocument | undefined) {
  return frogbotError('artifact.version-conflict', {
    data: {
      code: 'version_conflict',
      currentRevision: artifact?.revision ?? 0,
      updatedBy: artifact?.updatedBy ?? 'person',
      latestContent: artifact?.content,
    },
  });
}

function toVersion({
  id,
  createdAt,
  latest,
  version,
}: {
  id: DocID;
  createdAt: string;
  latest?: boolean;
  version: Partial<ArtifactDocument>;
}): ArtifactVersion {
  return { id, createdAt, ...(latest === undefined ? {} : { latest }), version };
}

function authorOf(req: FrogBotRequest): ArtifactAuthor {
  return req.context[ARTIFACT_AGENT_CONTEXT_KEY] === undefined ? 'person' : 'agent';
}

function isText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length <= max;
}

/** Stored suggestions, read leniently: anything malformed in storage counts as none. */
export function suggestionsOf(doc: Pick<ArtifactDocument, 'suggestions'> | undefined) {
  return Array.isArray(doc?.suggestions) ? doc.suggestions : [];
}

function nextSuggestions({
  value,
  original,
  author,
}: {
  value: unknown;
  original: ArtifactSuggestion[];
  author: ArtifactAuthor;
}): ArtifactSuggestion[] | string {
  if (value === undefined) return original;

  if (value !== null && !Array.isArray(value)) return 'Send suggestions as an array.';

  const byId = new Map(original.map((suggestion) => [suggestion.id, suggestion]));
  const next: ArtifactSuggestion[] = [];

  for (const entry of (value ?? []) as unknown[]) {
    const fields = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<
      string,
      unknown
    >;

    const kept = typeof fields.id === 'string' ? byId.get(fields.id) : undefined;

    if (kept) {
      if (!next.includes(kept)) next.push(kept);

      continue;
    }

    const anchor = (fields.anchor ?? {}) as Record<string, unknown>;
    const { quote, before, after } = anchor;
    const max = 200_000;

    if (
      !isText(quote, max) ||
      !isText(before, 4096) ||
      !isText(after, 4096) ||
      !isText(fields.change, max)
    ) {
      return 'Each suggestion needs `anchor: { quote, before, after }` and `change` as text.';
    }

    if (quote === fields.change) return "A suggestion's `change` must differ from its quote.";

    next.push({
      id: randomUUID(),
      author,
      createdAt: new Date().toISOString(),
      anchor: { quote, before, after },
      change: fields.change,
    });
  }

  if (author === 'agent' && original.some((suggestion) => !next.includes(suggestion))) {
    return 'Only a person accepts or rejects a suggestion.';
  }

  return next;
}

type ArtifactEdit = {
  id: DocID;
  revision: number;
  content: string;
  changes: TextChange[];
};

/** Keep known edit positions on the server. A diff can place repeated words on either side of an insert. */
export function artifactEditContext(
  id: DocID,
  revision: number,
  content: unknown,
  changes?: TextChange[],
) {
  if (!changes || typeof content !== 'string') return {};

  return { frogbotArtifactEdit: { id, revision, content, changes } satisfies ArtifactEdit };
}

function followKept(
  doc: ArtifactDocument | undefined,
  next: unknown,
  suggestions: ArtifactSuggestion[],
  req: FrogBotRequest,
): ArtifactSuggestion[] {
  if (typeof doc?.content !== 'string' || typeof next !== 'string' || doc.content === next) {
    return suggestions;
  }

  const original = suggestionsOf(doc);
  const edit = req.context.frogbotArtifactEdit as ArtifactEdit | undefined;
  const changes =
    edit?.id === doc.id && edit.revision === doc.revision && edit.content === next
      ? edit.changes
      : undefined;

  const kept = suggestions.filter((suggestion) => original.includes(suggestion));
  const followed = new Map(
    followSuggestions(doc.content, next, kept, changes).map((suggestion, index) => [
      kept[index],
      suggestion,
    ]),
  );

  return suggestions.map((suggestion) => followed.get(suggestion) ?? suggestion);
}

async function mergePersonVersion({ req, id }: { req: FrogBotRequest; id: DocID }): Promise<void> {
  const payload = toPayloadRequest(req).payload;

  const { docs } = await payload.findVersions({
    collection: CHAT_ARTIFACTS_SLUG,
    where: { parent: { equals: id } },
    sort: '-createdAt',
    limit: 2,
    depth: 0,
    req: toPayloadRequest(req),
    overrideAccess: true,
  });

  const [newest, previous] = docs.map(toVersion);

  if (!newest || !previous) return;

  const merge =
    newest.version.updatedBy === 'person' &&
    previous.version.updatedBy === 'person' &&
    Date.now() - new Date(previous.createdAt).getTime() < PERSON_VERSION_WINDOW_MS;

  if (!merge) return;

  await payload.db.updateVersion({
    collection: CHAT_ARTIFACTS_SLUG,
    id: previous.id,
    versionData: {
      ...previous,
      version: newest.version,
      ...('latest' in newest ? { latest: newest.latest } : {}),
      updatedAt: new Date().toISOString(),
    },
    req: toPayloadRequest(req),
  });

  await payload.db.deleteVersions({
    collection: CHAT_ARTIFACTS_SLUG,
    where: { id: { equals: newest.id } },
    req: toPayloadRequest(req),
  });
}

/**
 * The hidden collection that stores chat artifacts. Reading follows the chat; writing needs a chat
 * the person may write to. Every save bumps `revision`; a save that sends an older `revision` than
 * the stored one is refused with `artifact.version-conflict`. Each agent save is its own version,
 * and a person's saves within a minute of their version's start update that version. A text
 * artifact keeps open suggestions beside its content: a new one gets its id, author and time from
 * the server, a stored one keeps its fields whatever the body sends, and the agent may add
 * suggestions but never drop one. Each save re-anchors the open suggestions it kept, so they stay
 * on their own text.
 */
export function defaultChatArtifactsCollection({
  chatsSlug,
  kinds,
}: DefaultChatArtifactsCollectionProps): CollectionConfig {
  const bySlug = new Map(kinds.map((kind) => [kind.slug, kind]));

  const read: Access = async ({ req }) => {
    const chats = await readableChats({ req, chatsSlug });

    if (!chats) return false;

    const attached = { chat: { exists: true } };

    return chats === true ? attached : { and: [attached, scopeWhere(chats, 'chat')] };
  };

  const create: Access = ({ req, data }) =>
    writableChat({ req, chatsSlug, chatId: relationId((data as { chat?: unknown })?.chat) });

  const write: Access = async ({ req, id }) => {
    if (id === undefined) return false;

    const artifact = (await req.frogbot
      .findByID({ collection: CHAT_ARTIFACTS_SLUG, id, depth: 0, req, overrideAccess: true })
      .catch(() => undefined)) as ArtifactDocument | undefined;

    return writableChat({ req, chatsSlug, chatId: relationId(artifact?.chat) });
  };

  return {
    slug: CHAT_ARTIFACTS_SLUG,
    versions: { drafts: false, maxPerDoc: ARTIFACT_MAX_VERSIONS },
    authorship: false,
    custom: { frogbot: { internal: true } },
    typescript: { interface: 'FrogBotChatArtifact' },
    admin: { hidden: true, useAsTitle: 'title' },
    graphQL: false,
    access: { create, read, update: write, delete: write },
    endpoints: [reviewSuggestionEndpoint],
    hooks: {
      beforeChange: [
        ({ collection, data, operation, originalDoc, req }) => {
          const original = originalDoc as ArtifactDocument | undefined;
          const kindSlug = operation === 'update' ? original?.kind : (data.kind as unknown);
          const kind = typeof kindSlug === 'string' ? bySlug.get(kindSlug) : undefined;

          if (!kind) {
            const message = `Use one of these kinds: ${[...bySlug.keys()].join(', ')}.`;

            throw new ValidationError({
              collection: collection.slug,
              errors: [{ path: 'kind', message }],
            });
          }

          const content = data.content === undefined ? original?.content : data.content;
          const parsed = kind.content.safeParse(content);

          if (!parsed.success) {
            const message = `The content doesn't fit the ${kind.slug} kind: ${parsed.error.message}`;

            throw new ValidationError({
              collection: collection.slug,
              errors: [{ path: 'content', message }],
            });
          }

          const originalSuggestions = suggestionsOf(original);
          const suggestions = nextSuggestions({
            value: data.suggestions,
            original: originalSuggestions,
            author: authorOf(req),
          });

          if (typeof suggestions === 'string') {
            throw new ValidationError({
              collection: collection.slug,
              errors: [{ path: 'suggestions', message: suggestions }],
            });
          }

          if (suggestions.length > 0 && typeof parsed.data !== 'string') {
            throw new ValidationError({
              collection: collection.slug,
              errors: [{ path: 'suggestions', message: 'Only text artifacts take suggestions.' }],
            });
          }

          if (operation === 'create') {
            return {
              ...data,
              content: parsed.data,
              suggestions,
              revision: 1,
              updatedBy: authorOf(req),
            };
          }

          const followed = followKept(original, parsed.data, suggestions, req);
          const current = original?.revision ?? 0;
          const base = req.context.isRestoringVersion === true ? original?.revision : data.revision;
          const updatedBy = authorOf(req);
          const detachingChat =
            req.context[ARTIFACT_DETACH_CHAT_CONTEXT_KEY] === true && data.chat === null;

          const metadataOnly =
            detachingChat ||
            (data.content === undefined &&
              data.title === undefined &&
              data.suggestions === undefined &&
              base === undefined);

          if (!metadataOnly && typeof base === 'number' && original) {
            if (base !== original.revision) throw versionConflict(original);

            const claims = (req.context[ARTIFACT_CLAIM_CONTEXT_KEY] ??= []) as ArtifactClaim[];

            claims.push({
              id: original.id,
              base,
              original: {
                content: original.content,
                title: original.title ?? null,
                updatedBy: original.updatedBy,
                suggestions: originalSuggestions,
              },
            });
          }

          return {
            ...data,
            kind: original?.kind,
            chat: detachingChat ? null : original?.chat,
            content: parsed.data,
            suggestions: followed,
            revision: metadataOnly ? current : current + 1,
            updatedBy: metadataOnly ? (original?.updatedBy ?? updatedBy) : updatedBy,
          };
        },
      ],
      afterChange: [
        async ({ doc, operation, previousDoc, req }) => {
          if (operation === 'update') {
            const chat = relationId(previousDoc?.chat);

            if (chat !== undefined && doc.chat == null) {
              keepDetachedAssets(req, chat, doc);
            }

            await mergePersonVersion({ req, id: (doc as ArtifactDocument).id });
          }

          return doc;
        },
      ],
    },
    fields: [
      { name: 'kind', type: 'text', required: true, index: true },
      { name: 'title', type: 'text', maxLength: 200 },
      { name: 'content', type: 'json', validate: () => true },
      { name: 'suggestions', type: 'json', validate: () => true },
      { name: 'chat', type: 'relationship', relationTo: chatsSlug, index: true },
      { name: 'revision', type: 'number', defaultValue: 1 },
      { name: 'updatedBy', type: 'select', options: ['agent', 'person'], defaultValue: 'person' },
      {
        name: 'assets',
        type: 'relationship',
        relationTo: CHAT_ASSETS_SLUG,
        hasMany: true,
        validate: existingAssets,
      },
    ],
  };
}

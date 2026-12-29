import type { Where } from 'payload';

import type { Access, CollectionAccess } from '../../collections/config/types.js';
import type { CollectionConfig } from '../../collections/config/types.js';
import { toPayloadRequest } from '../../seams/request.js';
import type { FrogBotRequest } from '../../types/request.js';
import { relationID } from '../../utilities/relationID.js';
import { canWriteChat } from '../access/canWriteChat.js';
import type { ChatDocument } from '../findChat.js';
import { messageText } from '../messageText.js';
import { canRunLater } from '../turn/actor.js';
import { viewableParts } from '../turn/changeAccess.js';
import { type RunPart, summarizeRuns, summaryTools } from '../turn/summaries.js';

export const MESSAGE_USAGE_CONTEXT_KEY = 'frogbotMessageUsage';

/** Matches the messages that are part of the chat, leaving out the ones still queued to send. */
export const SENT_MESSAGES: Where = { status: { not_equals: 'queued' } };

export type MessageUsage = {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  reasoningTokens?: number;
  cachedInputTokens?: number;
  /** The prompt tokens of the reply's last step; the other counts add up every step. */
  lastStepInputTokens?: number;
  model?: string;
  provider?: string;
};

export function mergeUsage(
  previous: MessageUsage | null | undefined,
  next: MessageUsage,
): MessageUsage {
  const merged: MessageUsage = { ...previous, ...next };

  for (const key of [
    'inputTokens',
    'outputTokens',
    'totalTokens',
    'reasoningTokens',
    'cachedInputTokens',
  ] as const) {
    if (previous?.[key] !== undefined || next[key] !== undefined) {
      merged[key] = (previous?.[key] ?? 0) + (next[key] ?? 0);
    }
  }

  return merged;
}

export type DefaultMessagesCollectionProps = {
  slug: string;
  chatsSlug: string;
  access?: CollectionAccess;
};

const chatOwner: Access = ({ req }) => {
  const id = req.user?.id;

  return id !== undefined ? { 'chat.user': { equals: id } } : false;
};

const chatWriter: Access = ({ req }) => {
  const id = req.user?.id;

  if (id === undefined || req.context.channel) return false;

  return {
    'chat.user': { equals: id },
    'chat.channelKey': { exists: false },
    ...(canRunLater(req) ? {} : { status: { not_equals: 'queued' } }),
  };
};

function createAccess(chatsSlug: string): Access {
  return async ({ req, data }) => {
    if (!req.user) return false;

    if (data?.chat == null) return true;

    const chatId = relationID(data.chat);

    if (chatId === null) return false;

    const chat = (await req.frogbot.findByID({
      collection: chatsSlug,
      id: chatId,
      depth: 0,
      disableErrors: true,
      req,
      overrideAccess: true,
    })) as ChatDocument | null;

    return !!chat && canWriteChat({ req, chat });
  };
}

const readOnly = { create: () => false, update: () => false };

const hiddenAccess = { read: () => false, create: () => false, update: () => false };

const chatAgents = new WeakMap<object, Map<string, Promise<string | undefined>>>();

function chatAgent({
  req,
  chat,
  chatsSlug,
}: {
  req: FrogBotRequest;
  chat: unknown;
  chatsSlug: string;
}): Promise<string | undefined> {
  const agent = (chat as { agent?: unknown } | null)?.agent;

  if (typeof agent === 'string') return Promise.resolve(agent);

  const id = relationID(chat);

  if (id === null) return Promise.resolve(undefined);

  const byChat = chatAgents.get(req) ?? new Map<string, Promise<string | undefined>>();

  chatAgents.set(req, byChat);

  const found =
    byChat.get(String(id)) ??
    req.frogbot
      .findByID({
        collection: chatsSlug,
        id,
        depth: 0,
        disableErrors: true,
        overrideAccess: true,
        req,
      })
      .then(
        (doc) => {
          const slug = (doc as { agent?: unknown } | null)?.agent;

          return typeof slug === 'string' ? slug : undefined;
        },
        () => undefined,
      );

  byChat.set(String(id), found);

  return found;
}

export function defaultMessagesCollection({
  slug,
  chatsSlug,
  access,
}: DefaultMessagesCollectionProps): CollectionConfig {
  return {
    slug,
    versions: false,
    authorship: false,
    custom: { frogbot: { internal: true } },
    trash: true,
    disableDuplicate: true,
    admin: {
      hidden: true,
      icon: 'message-square-text',
      views: [{ type: 'list', defaultFields: ['chat', 'role', 'createdAt'] }],
    },
    access: {
      create: createAccess(chatsSlug),
      read: chatOwner,
      update: chatWriter,
      delete: chatWriter,
      ...access,
    },
    hooks: {
      beforeChange: [
        ({ context, data, originalDoc }) => {
          const usage = context[MESSAGE_USAGE_CONTEXT_KEY] as MessageUsage | undefined;
          if (usage) data.usage = mergeUsage(originalDoc?.usage as MessageUsage, usage);

          if ('parts' in data) {
            data.text = messageText({ role: data.role ?? originalDoc?.role, parts: data.parts });
          }

          return data;
        },
      ],
    },
    fields: [
      { name: 'id', type: 'text', required: true },
      {
        name: 'chat',
        type: 'relationship',
        relationTo: chatsSlug,
        required: true,
        index: true,
        access: { update: () => false },
      },
      {
        name: 'role',
        type: 'select',
        options: ['user', 'assistant', 'system'],
        required: true,
      },
      {
        name: 'parts',
        type: 'json',
        required: true,
        jsonSchema: [() => ({ tsType: "import('frogbot').UIMessage['parts']" })],
        hooks: {
          afterRead: [
            ({ overrideAccess, req, value }) =>
              overrideAccess || !Array.isArray(value)
                ? value
                : viewableParts(toPayloadRequest(req), value),
          ],
        },
      },
      { name: 'metadata', type: 'json' },
      {
        name: 'text',
        type: 'textarea',
        access: readOnly,
        admin: { hidden: true },
        validate: () => true,
      },
      {
        name: 'summaries',
        type: 'json',
        virtual: true,
        access: readOnly,
        admin: { hidden: true },
        jsonSchema: [() => ({ tsType: 'Record<string, string>' })],
        hooks: {
          afterRead: [
            async ({ req, siblingData }) => {
              if (!Array.isArray(siblingData.parts)) return undefined;

              const agent = await chatAgent({ req, chat: siblingData.chat, chatsSlug });

              return summarizeRuns({
                parts: siblingData.parts as RunPart[],
                tools: summaryTools(req, agent),
                i18n: req.i18n,
                logger: req.frogbot.logger,
              });
            },
          ],
        },
      },
      {
        name: 'status',
        type: 'select',
        options: ['active', 'queued'],
        defaultValue: 'active',
        index: true,
        access: readOnly,
      },
      {
        name: 'delivery',
        type: 'select',
        options: ['queue', 'steer'],
        access: readOnly,
      },
      { name: 'model', type: 'text', access: readOnly },
      { name: 'reasoning', type: 'text', access: readOnly },
      {
        name: 'author',
        type: 'json',
        access: readOnly,
        jsonSchema: [() => ({ tsType: "import('frogbot').TurnActor" })],
      },
      {
        name: 'settlements',
        type: 'json',
        access: readOnly,
        admin: { hidden: true },
        jsonSchema: [() => ({ tsType: "Record<string, import('frogbot').ClientToolSettlement>" })],
      },
      {
        name: 'context',
        type: 'json',
        access: hiddenAccess,
        admin: { hidden: true },
        jsonSchema: [() => ({ tsType: "import('frogbot').TurnContext" })],
      },
      {
        name: 'version',
        type: 'number',
        defaultValue: 0,
        access: readOnly,
        admin: { hidden: true },
      },
      {
        name: 'usage',
        type: 'group',
        access: readOnly,
        fields: [
          { name: 'inputTokens', type: 'number' },
          { name: 'outputTokens', type: 'number' },
          { name: 'totalTokens', type: 'number' },
          { name: 'reasoningTokens', type: 'number' },
          { name: 'cachedInputTokens', type: 'number' },
          { name: 'lastStepInputTokens', type: 'number' },
          { name: 'model', type: 'text' },
          { name: 'provider', type: 'text' },
        ],
      },
    ],
  };
}

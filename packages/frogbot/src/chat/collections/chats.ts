import { assertAgentAccess, assertChattable, getAgent } from '../../agents/service.js';
import type { Access, CollectionAccess } from '../../collections/config/types.js';
import type { CollectionConfig } from '../../collections/config/types.js';
import { frogbotError } from '../../errors/catalog.js';
import type { FieldHook } from '../../fields/config/types.js';
import type { Where } from '../../types/payload.js';
import type { FrogBotRequest } from '../../types/request.js';
import { resolveChannelLabel } from '../channelLabel.js';

/** Why server code started a chat. A chat with no `kind` is a person's own conversation. */
export const CHAT_KINDS = ['consult'] as const;

export type ChatKind = (typeof CHAT_KINDS)[number];

/** Matches a person's own chats, leaving out the consults server code started. */
export const PERSON_CHATS: Where = { kind: { not_equals: 'consult' } };

export type DefaultChatsCollectionProps = {
  slug: string;
  userSlug: string;
  access?: CollectionAccess;
};

function userID(req: FrogBotRequest): number | string | undefined {
  return req.user?.id;
}

const owner: Access = ({ req }) => {
  const id = userID(req);

  return id !== undefined ? { user: { equals: id } } : false;
};

const readOnly = { create: () => false, update: () => false };

const chattableAgent: FieldHook = async ({
  req,
  value,
  previousValue,
  operation,
  overrideAccess,
}) => {
  if (overrideAccess || value == null || (operation === 'update' && value === previousValue)) {
    return value;
  }

  if (typeof value !== 'string' || !value) {
    const message = '`agent` must be an agent slug.';

    throw frogbotError('request.invalid', {
      detail: message,
      fields: [{ path: 'agent', message }],
    });
  }

  const agent = getAgent({ req, slug: value });

  await assertAgentAccess({ req, agent });
  assertChattable({ agent });

  if (agent.config.hidden) {
    const message = `Agent '${value}' is hidden, so a chat can't move to it.`;

    throw frogbotError('request.invalid', {
      detail: message,
      fields: [{ path: 'agent', message }],
    });
  }

  return value;
};

export function defaultChatsCollection({
  slug,
  userSlug,
  access,
}: DefaultChatsCollectionProps): CollectionConfig {
  return {
    slug,
    versions: false,
    authorship: false,
    custom: { frogbot: { internal: true } },
    trash: true,
    admin: {
      icon: 'bubble-chat',
      useAsTitle: 'title',
      views: [
        {
          type: 'list',
          defaultFields: ['title', 'user', 'agent', 'channel', 'lastMessageAt'],
        },
      ],
    },
    access: {
      create: ({ req }) => !!req.user,
      read: owner,
      update: owner,
      delete: owner,
      ...access,
    },
    fields: [
      { name: 'title', type: 'text' },
      {
        name: 'user',
        type: 'relationship',
        relationTo: userSlug,
        index: true,
        hooks: {
          beforeChange: [({ req, value }) => value ?? userID(req)],
        },
      },
      { name: 'agent', type: 'text', index: true, hooks: { beforeChange: [chattableAgent] } },
      {
        name: 'parentChat',
        type: 'relationship',
        relationTo: slug,
        index: true,
        access: readOnly,
        admin: { readOnly: true },
      },
      {
        name: 'kind',
        type: 'select',
        options: [...CHAT_KINDS],
        index: true,
        access: readOnly,
        admin: { readOnly: true },
      },
      {
        name: 'channel',
        type: 'text',
        index: true,
        access: readOnly,
        admin: {
          components: { Cell: '@frogbotai/ui/admin#FieldCell' },
          custom: { frogbot: { kind: { type: 'channel' } } },
        },
      },
      { name: 'externalId', type: 'text', index: true, access: readOnly },
      {
        name: 'channelKey',
        type: 'text',
        unique: true,
        access: readOnly,
        admin: { hidden: true },
      },
      {
        name: 'channelThread',
        type: 'json',
        access: readOnly,
        admin: { hidden: true },
        jsonSchema: [() => ({ tsType: "import('frogbot').ChannelThreadReference" })],
      },
      {
        name: 'channelLabel',
        type: 'text',
        virtual: true,
        access: readOnly,
        admin: { hidden: true },
        hooks: {
          afterRead: [({ req, siblingData }) => resolveChannelLabel({ req, chat: siblingData })],
        },
      },
      { name: 'lastMessageAt', type: 'date', index: true },
      { name: 'autoApprove', type: 'checkbox', defaultValue: false },
      {
        name: 'toolGrants',
        type: 'json',
        access: readOnly,
        admin: { hidden: true },
        jsonSchema: [() => ({ tsType: "import('frogbot').ToolGrant[]" })],
      },
      {
        name: 'instructions',
        type: 'json',
        access: { read: () => false, create: () => false, update: () => false },
        admin: { hidden: true },
        jsonSchema: [() => ({ tsType: "import('frogbot').ChatBaseline" })],
      },
      {
        name: 'todos',
        type: 'json',
        jsonSchema: [() => ({ tsType: "import('frogbot/tools').TodoItem[]" })],
      },
    ],
  };
}

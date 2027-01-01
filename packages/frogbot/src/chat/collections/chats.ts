import { assertAgentAccess, assertChattable, getAgent } from '../../agents/service.js';
import type { Access, CollectionAccess } from '../../collections/config/types.js';
import type { CollectionConfig } from '../../collections/config/types.js';
import { frogbotError } from '../../errors/catalog.js';
import { FIELD_CELL_PATH } from '../../fields/config/fieldCell.js';
import type { FieldHook } from '../../fields/config/types.js';
import type { Where } from '../../types/payload.js';
import { resolveChannelLabel } from '../channelLabel.js';
import { THREAD_STATUSES, TURN_OUTCOMES } from '../turn/threadStatus.js';

/**
 * Why server code started a chat. A chat with no `kind` is a person's own conversation. A `consult`
 * answers one question for the run that started it; a `thread` works in the background for the
 * chat that started it, and its person can open and write to it.
 */
export const CHAT_KINDS = ['consult', 'thread'] as const;

export type ChatKind = (typeof CHAT_KINDS)[number];

/** Matches a person's own chats, leaving out the consults and threads server code started. */
export const PERSON_CHATS: Where = {
  and: [{ kind: { not_equals: 'consult' } }, { kind: { not_equals: 'thread' } }],
};

const writtenByTurns: FieldHook = ({ field, operation, siblingData, value }) => {
  if (operation === 'create' || !('name' in field)) return value;

  delete siblingData[field.name];

  return undefined;
};

export type DefaultChatsCollectionProps = {
  slug: string;
  userSlug: string;
  access?: CollectionAccess;
};

const owner: Access = ({ req }) => {
  const id = req.user?.id;

  return id !== undefined ? { user: { equals: id } } : false;
};

const readOnly = { create: () => false, update: () => false };

const invalidAgent = (message: string) =>
  frogbotError('request.invalid', { detail: message, fields: [{ path: 'agent', message }] });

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

  if (typeof value !== 'string' || !value) throw invalidAgent('`agent` must be an agent slug.');

  const agent = getAgent({ req, slug: value });

  await assertAgentAccess({ req, agent });
  assertChattable({ agent });

  if (agent.config.hidden) {
    throw invalidAgent(`Agent '${value}' is hidden, so a chat can't move to it.`);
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
          beforeChange: [({ req, value }) => value ?? req.user?.id],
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
        name: 'status',
        type: 'select',
        options: [...THREAD_STATUSES],
        index: true,
        access: readOnly,
        admin: { readOnly: true },
        hooks: { beforeChange: [writtenByTurns] },
      },
      {
        name: 'lastOutcome',
        type: 'select',
        options: [...TURN_OUTCOMES],
        access: readOnly,
        admin: { readOnly: true },
        hooks: { beforeChange: [writtenByTurns] },
      },
      {
        name: 'channel',
        type: 'text',
        index: true,
        access: readOnly,
        admin: {
          components: { Cell: FIELD_CELL_PATH },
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

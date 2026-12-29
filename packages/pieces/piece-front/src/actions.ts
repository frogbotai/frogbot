import { quoted, times } from 'frogbot/pieces';
import { z } from 'zod';

import { query, toBody } from './client.js';
import { defineAction } from './define.js';
import { messageFields, sendMessageBody } from './message.js';
import { channels, contacts, conversations, links, tags, teammates } from './options.js';
import { handleSource, id, listOutput, objectOutput, success, successOutput } from './schemas.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return objectOutput.safeParse(value).success;
}

export const addComment = defineAction({
  slug: 'addComment',
  label: { en: 'Add comment' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'commented on a Front conversation'
      : `added ${calls.length} Front comments`,
  description: 'Add an internal comment to a conversation.',
  input: z.object({ conversationId: id('Conversation'), authorId: id('Author'), body: z.string() }),
  output: objectOutput,
  idempotent: false,
  options: { conversationId: conversations, authorId: teammates },
  run: ({ client, input }) =>
    client.request('POST', `/conversations/${input.conversationId}/comments`, {
      body: input.body,
      author_id: input.authorId,
    }),
});

export const addContactHandle = defineAction({
  slug: 'addContactHandle',
  label: { en: 'Add contact handle' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.handle,
          (handle) => `added handle ${handle} to a Front contact`,
          'added a handle to a Front contact',
        )
      : `added ${calls.length} Front contact handles`,
  description: 'Add a handle to a contact.',
  input: z.object({ contactId: id('Contact'), source: handleSource, handle: z.string().min(1) }),
  output: successOutput,
  idempotent: false,
  options: { contactId: contacts },
  async run({ client, input }) {
    await client.request('POST', `/contacts/${input.contactId}/handles`, {
      source: input.source,
      handle: input.handle,
    });

    return success(`Handle added to contact ${input.contactId}.`);
  },
});

const conversationLinks = z.object({
  conversationId: id('Conversation'),
  linkIds: z.array(z.string()).min(1),
});

const conversationTags = z.object({
  conversationId: id('Conversation'),
  tagIds: z.array(z.string()).min(1),
});

export const addConversationLinks = defineAction({
  slug: 'addConversationLinks',
  label: { en: 'Add conversation links' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'added links to a Front conversation'
      : `added links to ${calls.length} Front conversations`,
  description: 'Add conversation links.',
  input: conversationLinks,
  output: successOutput,
  idempotent: true,
  options: { conversationId: conversations, linkIds: links },
  async run({ client, input }) {
    await client.request('POST', `/conversations/${input.conversationId}/links`, {
      link_ids: input.linkIds,
    });

    return success(`links added to conversation ${input.conversationId}.`);
  },
});

export const addConversationTags = defineAction({
  slug: 'addConversationTags',
  label: { en: 'Add conversation tags' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'added tags to a Front conversation'
      : `added tags to ${calls.length} Front conversations`,
  description: 'Add conversation tags.',
  input: conversationTags,
  output: successOutput,
  idempotent: true,
  options: { conversationId: conversations, tagIds: tags },
  async run({ client, input }) {
    await client.request('POST', `/conversations/${input.conversationId}/tags`, {
      tag_ids: input.tagIds,
    });

    return success(`tags added to conversation ${input.conversationId}.`);
  },
});

export const removeConversationLinks = defineAction({
  slug: 'removeConversationLinks',
  label: { en: 'Remove conversation links' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'removed links from a Front conversation'
      : `removed links from ${calls.length} Front conversations`,
  description: 'Remove conversation links.',
  input: conversationLinks,
  output: successOutput,
  idempotent: true,
  options: { conversationId: conversations, linkIds: links },
  async run({ client, input }) {
    await client.request('DELETE', `/conversations/${input.conversationId}/links`, {
      link_ids: input.linkIds,
    });

    return success(`links removed from conversation ${input.conversationId}.`);
  },
});

export const removeConversationTags = defineAction({
  slug: 'removeConversationTags',
  label: { en: 'Remove conversation tags' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'removed tags from a Front conversation'
      : `removed tags from ${calls.length} Front conversations`,
  description: 'Remove conversation tags.',
  input: conversationTags,
  output: successOutput,
  idempotent: true,
  options: { conversationId: conversations, tagIds: tags },
  async run({ client, input }) {
    await client.request('DELETE', `/conversations/${input.conversationId}/tags`, {
      tag_ids: input.tagIds,
    });

    return success(`tags removed from conversation ${input.conversationId}.`);
  },
});

export const assignConversation = defineAction({
  slug: 'assignConversation',
  label: { en: 'Assign conversation' },
  summary: ({ calls }) =>
    calls.length === 1
      ? calls[0].input.assigneeId
        ? 'assigned a Front conversation'
        : 'unassigned a Front conversation'
      : `changed the assignee of ${calls.length} Front conversations`,
  description: 'Assign or unassign a conversation.',
  input: z.object({ conversationId: id('Conversation'), assigneeId: id('Assignee').optional() }),
  output: successOutput,
  idempotent: true,
  options: { conversationId: conversations, assigneeId: teammates },
  async run({ client, input }) {
    await client.request(
      'PUT',
      `/conversations/${input.conversationId}/assignee`,
      input.assigneeId ? { assignee_id: input.assigneeId } : {},
    );

    return success(`Conversation ${input.conversationId} assignee changed.`);
  },
});

export const createAccount = defineAction({
  slug: 'createAccount',
  label: { en: 'Create account' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `created Front account ${name}`,
          'created a Front account',
        )
      : `created ${calls.length} Front accounts`,
  description: 'Create a company account.',
  input: z.object({
    name: z.string().min(1),
    description: z.string().optional(),
    domains: z.array(z.string()).optional(),
    externalId: z.string().optional(),
    customFields: objectOutput.default({}),
  }),
  output: objectOutput,
  idempotent: false,
  run: ({ client, input }) => client.request('POST', '/accounts', toBody(input)),
});

export const createContact = defineAction({
  slug: 'createContact',
  label: { en: 'Create contact' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `created Front contact ${name}`,
          'created a Front contact',
        )
      : `created ${calls.length} Front contacts`,
  description: 'Create a contact.',
  input: z.object({
    name: z.string().optional(),
    description: z.string().optional(),
    handles: z.array(z.object({ handle: z.string(), source: handleSource })).min(1),
    avatarUrl: z.string().url().optional(),
    links: z.array(z.string()).optional(),
    groupNames: z.array(z.string()).optional(),
    listNames: z.array(z.string()).optional(),
    customFields: objectOutput.default({}),
  }),
  output: objectOutput,
  idempotent: false,
  run: ({ client, input }) => client.request('POST', '/contacts', toBody(input)),
});

export const createDraft = defineAction({
  slug: 'createDraft',
  label: { en: 'Create draft' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.subject,
          (subject) => `created Front draft ${subject}`,
          'created a Front draft',
        )
      : `created ${calls.length} Front drafts`,
  description: 'Create a draft for a new conversation.',
  input: z.object({
    channelId: id('Channel'),
    ...messageFields,
    to: z.array(z.string()).min(1),
    mode: z.enum(['private', 'shared']).default('private'),
    signatureId: z.string().optional(),
    shouldAddDefaultSignature: z.boolean().default(false),
  }),
  output: objectOutput,
  idempotent: false,
  options: { channelId: channels },
  run: (args) => sendMessageBody({ ...args, path: `/channels/${args.input.channelId}/drafts` }),
});

export const createDraftReply = defineAction({
  slug: 'createDraftReply',
  label: { en: 'Create draft reply' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'drafted a reply to a Front conversation'
      : `drafted ${calls.length} Front replies`,
  description: 'Create a draft reply to a conversation.',
  input: z.object({
    conversationId: id('Conversation'),
    ...messageFields,
    authorId: id('Author').optional(),
    channelId: id('Channel').optional(),
    mode: z.enum(['private', 'shared']).default('private'),
    signatureId: z.string().optional(),
    shouldAddDefaultSignature: z.boolean().default(false),
  }),
  output: objectOutput,
  idempotent: false,
  options: { conversationId: conversations, authorId: teammates, channelId: channels },
  run: (args) =>
    sendMessageBody({ ...args, path: `/conversations/${args.input.conversationId}/drafts` }),
});

export const createLink = defineAction({
  slug: 'createLink',
  label: { en: 'Create link' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(calls[0].input.name, (name) => `created Front link ${name}`, 'created a Front link')
      : `created ${calls.length} Front links`,
  description: 'Create an external link.',
  input: z.object({
    name: z.string().min(1),
    externalUrl: z.string().url(),
    pattern: z.string().optional(),
  }),
  output: objectOutput,
  idempotent: false,
  run: ({ client, input }) => client.request('POST', '/links', toBody(input)),
});

export const listAccounts = defineAction({
  slug: 'listAccounts',
  label: { en: 'List accounts' },
  summary: times('listed Front accounts'),
  description: 'List accounts with optional filters.',
  input: z.object({
    emailDomain: z.string().optional(),
    externalId: z.string().optional(),
    limit: z.number().int().min(1).max(100).optional(),
    pageToken: z.string().optional(),
    sortBy: z.enum(['created_at', 'updated_at']).optional(),
    sortOrder: z.enum(['asc', 'desc']).optional(),
  }),
  output: listOutput,
  idempotent: true,
  async run({ client, input }) {
    const response = await client.request(
      'GET',
      `/accounts${query({ limit: input.limit, page_token: input.pageToken, sort_by: input.sortBy, sort_order: input.sortOrder })}`,
    );

    const results = Array.isArray(response._results) ? response._results : [];

    return results.filter((account) => {
      if (!isRecord(account)) return false;

      return (
        (!input.emailDomain || account.email_domain === input.emailDomain) &&
        (!input.externalId || account.external_id === input.externalId)
      );
    });
  },
});

export const searchContacts = defineAction({
  slug: 'searchContacts',
  label: { en: 'Search contacts' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.query,
          (query) => `searched Front contacts for ${query}`,
          'searched Front contacts',
        )
      : `searched Front contacts ${calls.length} times`,
  description: 'Search contacts.',
  input: z.object({
    email: z.string().optional(),
    phone: z.string().optional(),
    query: z.string().optional(),
    limit: z.number().int().min(1).optional(),
    pageToken: z.string().optional(),
  }),
  output: objectOutput,
  idempotent: true,
  run: ({ client, input }) =>
    client.request(
      'GET',
      `/contacts${query({ 'q[types]': input.email, 'q[handles]': input.phone, q: input.query, limit: input.limit, page_token: input.pageToken })}`,
    ),
});

export const searchConversations = defineAction({
  slug: 'searchConversations',
  label: { en: 'Search conversations' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.query,
          (query) => `searched Front conversations for ${query}`,
          'searched Front conversations',
        )
      : `searched Front conversations ${calls.length} times`,
  description: 'Search conversations.',
  input: z.object({
    query: z.string().min(1),
    limit: z.number().int().min(1).optional(),
    pageToken: z.string().optional(),
  }),
  output: objectOutput,
  idempotent: true,
  run: ({ client, input }) =>
    client.request(
      'GET',
      `/conversations/search${query({ q: input.query, limit: input.limit, page_token: input.pageToken })}`,
    ),
});

export const removeContactHandle = defineAction({
  slug: 'removeContactHandle',
  label: { en: 'Remove contact handle' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.handle,
          (handle) => `removed handle ${handle} from a Front contact`,
          'removed a handle from a Front contact',
        )
      : `removed ${calls.length} Front contact handles`,
  description: 'Remove a handle from a contact.',
  input: z.object({
    contactId: id('Contact'),
    handle: z.string().min(1),
    source: handleSource,
    force: z.boolean().default(false),
  }),
  output: successOutput,
  idempotent: true,
  options: { contactId: contacts },
  async run({ client, input }) {
    await client.request('DELETE', `/contacts/${input.contactId}/handles`, {
      handle: input.handle,
      source: input.source,
      force: input.force,
    });

    return success(`Handle ${input.handle} removed from contact ${input.contactId}.`);
  },
});

export const sendMessage = defineAction({
  slug: 'sendMessage',
  label: { en: 'Send message' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.subject,
          (subject) => `sent Front message ${subject}`,
          'sent a Front message',
        )
      : `sent ${calls.length} Front messages`,
  description: 'Send a message that starts a conversation.',
  input: z.object({
    channelId: id('Channel'),
    ...messageFields,
    to: z.array(z.string()).min(1),
    tagIds: z.array(z.string()).optional(),
  }),
  output: objectOutput,
  idempotent: false,
  options: { channelId: channels, tagIds: tags },
  run(args) {
    const { tagIds, ...input } = args.input;

    return sendMessageBody({
      ...args,
      path: `/channels/${input.channelId}/messages`,
      input: { ...input, options: tagIds && { tag_ids: tagIds } },
    });
  },
});

export const sendReply = defineAction({
  slug: 'sendReply',
  label: { en: 'Send reply' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'replied to a Front conversation' : `sent ${calls.length} Front replies`,
  description: 'Send a reply to a conversation.',
  input: z.object({
    conversationId: id('Conversation'),
    ...messageFields,
    authorId: id('Author').optional(),
    channelId: id('Channel').optional(),
  }),
  output: objectOutput,
  idempotent: false,
  options: { conversationId: conversations, authorId: teammates, channelId: channels },
  run: (args) =>
    sendMessageBody({ ...args, path: `/conversations/${args.input.conversationId}/messages` }),
});

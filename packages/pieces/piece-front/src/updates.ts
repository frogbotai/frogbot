import type { PieceActionDefinition } from 'frogbot/pieces';
import { z } from 'zod';

import type { FrontClient } from './client.js';
import type { FrontOptions } from './config.js';
import { defineAction } from './define.js';
import {
  accounts,
  compact,
  contacts,
  conversations,
  id,
  links,
  objectOutput,
  success,
  successOutput,
} from './helpers.js';

function updateAction<const TSlug extends string, TInput extends z.ZodObject>(
  slug: TSlug,
  resource: 'accounts' | 'contacts' | 'conversations' | 'links',
  schema: TInput,
  idKey: keyof z.output<TInput> & string,
  options: PieceActionDefinition<TInput, typeof objectOutput, FrontOptions, FrontClient>['options'],
) {
  const noun = resource.slice(0, -1);

  return defineAction({
    slug,
    label: { en: `Update ${noun}` },
    summary: ({ calls }) =>
      calls.length === 1 ? `updated a Front ${noun}` : `updated ${calls.length} Front ${resource}`,
    description: `Update a Front ${noun}.`,
    input: schema,
    output: resource === 'accounts' ? objectOutput : successOutput,
    idempotent: true,
    options,
    async run({ client, input }) {
      const mapping: Record<string, string> = {
        avatarUrl: 'avatar_url',
        customFields: 'custom_fields',
        externalUrl: 'external_url',
        assigneeId: 'assignee_id',
        inboxId: 'inbox_id',
        tagIds: 'tag_ids',
      };

      const body = Object.fromEntries(
        Object.entries(compact(input, [idKey])).map(([key, value]) => [mapping[key] ?? key, value]),
      );

      const response = await client.request('PATCH', `/${resource}/${input[idKey]}`, body);

      return resource === 'accounts'
        ? response
        : success(`${resource.slice(0, -1)} ${input[idKey]} updated.`);
    },
  });
}

export const updateAccount = updateAction(
  'updateAccount',
  'accounts',
  z.object({
    accountId: id('Account'),
    name: z.string().optional(),
    description: z.string().optional(),
    domains: z.array(z.string()).optional(),
    customFields: objectOutput.optional(),
  }),
  'accountId',
  { accountId: accounts },
);
export const updateContact = updateAction(
  'updateContact',
  'contacts',
  z.object({
    contactId: id('Contact'),
    name: z.string().optional(),
    description: z.string().optional(),
    avatarUrl: z.string().url().optional(),
    links: z.array(z.string()).optional(),
  }),
  'contactId',
  { contactId: contacts },
);
export const updateConversation = updateAction(
  'updateConversation',
  'conversations',
  z.object({
    conversationId: id('Conversation'),
    status: z.enum(['open', 'archived', 'deleted']).optional(),
    assigneeId: id('Assignee').optional(),
    inboxId: id('Inbox').optional(),
    tagIds: z.array(z.string()).optional(),
  }),
  'conversationId',
  { conversationId: conversations },
);
export const updateLink = updateAction(
  'updateLink',
  'links',
  z.object({
    linkId: id('Link'),
    name: z.string().optional(),
    externalUrl: z.string().url().optional(),
  }),
  'linkId',
  { linkId: links },
);

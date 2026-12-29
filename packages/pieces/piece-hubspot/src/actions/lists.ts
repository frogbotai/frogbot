import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import type { HubSpotClient } from '../client.js';
import { recordId } from '../config.js';
import { findContactId } from '../contacts.js';
import { defineAction } from '../define.js';
import { contactListOptions } from './options.js';

const input = z.object({
  listId: recordId('List ID').meta({
    description: 'A MANUAL or SNAPSHOT contact list; active lists manage their own members.',
  }),
  email: z.string().min(1).meta({ label: 'Contact email' }),
});

const membershipUpdate = z.object({
  recordsIdsAdded: z.array(z.string()).optional().default([]),
  recordIdsRemoved: z.array(z.string()).optional().default([]),
  recordIdsMissing: z.array(z.string()).optional().default([]),
});

const output = z.object({
  contactId: z.string(),
  recordsIdsAdded: z.array(z.string()),
  recordIdsRemoved: z.array(z.string()),
  recordIdsMissing: z.array(z.string()),
});

type Membership = {
  client: HubSpotClient;
  input: z.output<typeof input>;
  signal?: AbortSignal;
};

async function changeMembership(
  { client, input: { listId, email }, signal }: Membership,
  change: 'add' | 'remove',
) {
  const contactId = await findContactId(client, email, signal);

  if (!contactId) throw new Error(`No contact with email '${email}' was found.`);

  const result = await client.request(membershipUpdate, {
    method: 'PUT',
    path: `/crm/v3/lists/${listId}/memberships/${change}`,
    body: [contactId],
    signal,
  });

  return { contactId, ...result };
}

export const addContactToList = defineAction({
  slug: 'addContactToList',
  label: { en: 'Add contact to list' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.email,
          (email) => `added ${email} to a HubSpot list`,
          'added a contact to a HubSpot list',
        )
      : `added ${calls.length} contacts to HubSpot lists`,
  description: 'Add the contact with this email to a manual contact list.',
  input,
  output,
  idempotent: false,
  options: { listId: contactListOptions },
  run: (args) => changeMembership(args, 'add'),
});

export const removeContactFromList = defineAction({
  slug: 'removeContactFromList',
  label: { en: 'Remove contact from list' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.email,
          (email) => `removed ${email} from a HubSpot list`,
          'removed a contact from a HubSpot list',
        )
      : `removed ${calls.length} contacts from HubSpot lists`,
  description:
    'Remove the contact with this email from a manual contact list. Throws when the contact was not a member.',
  input,
  output,
  idempotent: false,
  options: { listId: contactListOptions },
  async run(args) {
    const result = await changeMembership(args, 'remove');

    if (result.recordIdsRemoved.length === 0) {
      throw new Error(
        `Contact with email '${args.input.email}' wasn't a member of list with id '${args.input.listId}'.`,
      );
    }

    return result;
  },
});

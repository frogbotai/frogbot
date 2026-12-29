import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { accountingRequest } from '../client.js';
import { apiDefaults, defineAction } from '../define.js';
import { equals } from '../filter.js';
import { tenant } from '../schemas.js';
import { lookupAction } from './lookup.js';

const createOrUpdateContactInput = z.object({
  ...tenant,
  contactId: z.string().optional(),
  name: z.string().min(1),
  email: z.string().email().optional(),
});

export const createOrUpdateContact = defineAction({
  ...apiDefaults,
  slug: 'createOrUpdateContact',
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(calls[0].input.name, (name) => `saved Xero contact ${name}`, 'saved a Xero contact')
      : `saved ${calls.length} Xero contacts`,
  label: 'Create or update contact',
  description: 'Create a Xero contact or update one by ID.',
  input: createOrUpdateContactInput,
  async run({ input, client, signal }) {
    return accountingRequest(client, {
      tenantId: input.tenantId,
      path: `/Contacts${input.contactId ? `/${input.contactId}` : ''}`,
      method: 'POST',
      body: { Contacts: [{ Name: input.name, EmailAddress: input.email }] },
      signal,
    });
  },
});

export const findOrCreateContact = defineAction({
  ...apiDefaults,
  slug: 'findOrCreateContact',
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `found or created Xero contact ${name}`,
          'found or created a Xero contact',
        )
      : `found or created ${calls.length} Xero contacts`,
  label: 'Find or create contact',
  description: 'Find a contact by name or create it.',
  input: createOrUpdateContactInput.omit({ contactId: true }),
  idempotent: true,
  async run({ input, client, signal }) {
    const existing = await accountingRequest(client, {
      tenantId: input.tenantId,
      path: '/Contacts',
      query: { where: equals('Name', input.name) },
      signal,
    });

    if (Array.isArray(existing.Contacts) && existing.Contacts.length) return existing;

    return accountingRequest(client, {
      tenantId: input.tenantId,
      path: '/Contacts',
      method: 'POST',
      body: { Contacts: [{ Name: input.name, EmailAddress: input.email }] },
      signal,
    });
  },
});

export const findContact = lookupAction(
  'findContact',
  'Find contact',
  'contacts',
  '/Contacts',
  (input) =>
    input.searchBy === 'SEARCH_TERM'
      ? { SearchTerm: input.value, page: input.page ?? 1 }
      : {
          where: equals(
            input.searchBy === 'ACCOUNT_NUMBER' ? 'AccountNumber' : 'Name',
            input.value,
          ),
          page: input.page ?? 1,
        },
);

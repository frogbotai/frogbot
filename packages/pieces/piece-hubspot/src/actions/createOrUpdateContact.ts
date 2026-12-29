import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { findContactId } from '../contacts.js';
import { defineAction } from '../define.js';
import { format } from '../objects.js';
import { crmRecord } from '../records.js';
import { objectProperties } from './crud.js';

export const createOrUpdateContact = defineAction({
  slug: 'createOrUpdateContact',
  label: { en: 'Create or update contact' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.email,
          (email) => `created or updated HubSpot contact ${email}`,
          'created or updated a HubSpot contact',
        )
      : `created or updated ${calls.length} HubSpot contacts`,
  description:
    "Update the contact with this email, or create one when there is none. Returns HubSpot's created or updated contact.",
  input: z.object({
    email: z.string().min(1).meta({ label: 'Contact email' }),
    objectProperties,
  }),
  output: crmRecord,
  idempotent: false,
  async run({ client, input, signal }) {
    const properties = format(input.objectProperties, false);
    const id = await findContactId(client, input.email, signal);

    return id
      ? client.request(crmRecord, {
          method: 'PATCH',
          path: `/crm/v3/objects/contacts/${id}`,
          body: { properties },
          signal,
        })
      : client.request(crmRecord, {
          method: 'POST',
          path: '/crm/v3/objects/contacts',
          body: { properties: { ...properties, email: input.email } },
          signal,
        });
  },
});

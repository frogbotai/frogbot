import { z } from 'zod';

import type { HubSpotClient } from './client.js';

/** The ID of the contact with this email, or `undefined` when there is none. */
export async function findContactId(
  client: HubSpotClient,
  email: string,
  signal?: AbortSignal,
): Promise<string | undefined> {
  const found = await client.request(z.object({ results: z.array(z.object({ id: z.string() })) }), {
    method: 'POST',
    path: '/crm/v3/objects/contacts/search',
    body: {
      limit: 1,
      filterGroups: [{ filters: [{ propertyName: 'email', operator: 'EQ', value: email }] }],
    },
    signal,
  });

  return found.results[0]?.id;
}

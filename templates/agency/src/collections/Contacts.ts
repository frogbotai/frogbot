import type { CollectionConfig } from 'frogbot';
import { phoneField } from 'frogbot';

import { teamAccess } from '../roles';

/** A person at a client. It sets no views, so it shows the list FrogBot gives every collection. */
export const Contacts: CollectionConfig = {
  slug: 'contacts',
  access: teamAccess,
  admin: { group: 'Clients', icon: 'profile', useAsTitle: 'name' },
  fields: [
    { name: 'name', type: 'text', required: true },
    { name: 'email', type: 'email' },
    phoneField({ name: 'phone' }),
    { name: 'client', type: 'relationship', relationTo: 'clients' },
    { name: 'jobTitle', type: 'text' },
  ],
};

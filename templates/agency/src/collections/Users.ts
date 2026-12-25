import { avatarField, type CollectionConfig } from 'frogbot';

import { nameFromEmail, nameOrEmail } from '../hooks/users';
import { aiLimitAccess, firstUserIsAdmin, userAccess } from '../roles';

export const Users: CollectionConfig = {
  slug: 'users',
  access: userAccess,
  admin: { icon: 'people', settings: true, useAsTitle: 'name' },
  auth: true,
  hooks: { beforeChange: [firstUserIsAdmin, nameFromEmail] },
  fields: [
    { name: 'name', type: 'text', hooks: { afterRead: [nameOrEmail] } },
    avatarField(),
    { name: 'jobTitle', type: 'text' },
    { name: 'monthlyBudget', type: 'number', access: aiLimitAccess },
    {
      name: 'models',
      type: 'select',
      hasMany: true,
      options: [],
      access: aiLimitAccess,
    },
  ],
};

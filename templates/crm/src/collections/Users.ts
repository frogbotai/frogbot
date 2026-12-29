import { firstUserIsAdmin } from '@frogbotai/plugin-roles';
import { avatarField, type CollectionConfig } from 'frogbot';

import { aiLimitAccess, userAccess } from '../roles';

export const Users: CollectionConfig = {
  slug: 'users',
  access: userAccess,
  admin: { icon: 'people', settings: true, useAsTitle: 'name' },
  auth: true,
  hooks: { beforeChange: [firstUserIsAdmin] },
  fields: [
    { name: 'name', type: 'text', required: true },
    avatarField(),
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

import type { CollectionConfig } from 'frogbot';

import {
  aiLimitAccess,
  firstUserIsAdmin,
  keepAnAdmin,
  keepAnAdminOnDelete,
  userAccess,
} from '../roles';

export const Users: CollectionConfig = {
  slug: 'users',
  access: userAccess,
  admin: { icon: 'people', settings: true, useAsTitle: 'name' },
  auth: true,
  hooks: {
    beforeChange: [firstUserIsAdmin, keepAnAdmin],
    beforeDelete: [keepAnAdminOnDelete],
  },
  fields: [
    { name: 'name', type: 'text' },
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

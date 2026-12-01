import type { CollectionConfig } from 'frogbot';

import { resetLinkExpiration, sendInvite } from '../invites';
import {
  aiLimitAccess,
  firstUserIsAdmin,
  keepAnAdmin,
  keepAnAdminOnDelete,
  keepSignInWithSession,
  userAccess,
} from '../roles';

export const Users: CollectionConfig = {
  slug: 'users',
  access: userAccess,
  admin: { icon: 'people', settings: true, useAsTitle: 'name' },
  auth: { forgotPassword: { expiration: resetLinkExpiration } },
  hooks: {
    beforeChange: [firstUserIsAdmin, keepAnAdmin, keepSignInWithSession],
    afterChange: [sendInvite],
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

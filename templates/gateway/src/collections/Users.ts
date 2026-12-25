import { firstUserIsAdmin } from '@frogbotai/plugin-roles';
import type { CollectionConfig } from 'frogbot';

import { resetLinkExpiration, sendInvite } from '../invites';
import {
  aiLimitAccess,
  keepAnAdmin,
  keepSignInWithSession,
  userAccess,
} from '../roles';

export const Users: CollectionConfig = {
  slug: 'users',
  access: userAccess,
  admin: { icon: 'people', settings: true, useAsTitle: 'name' },
  auth: { forgotPassword: { expiration: resetLinkExpiration } },
  hooks: {
    beforeChange: [firstUserIsAdmin, keepSignInWithSession],
    beforeOperation: [keepAnAdmin],
    afterChange: [sendInvite],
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

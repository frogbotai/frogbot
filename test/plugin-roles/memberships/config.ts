import type { RoleSlug } from '@frogbotai/plugin-roles';
import { allow, rolesPlugin } from '@frogbotai/plugin-roles';

import { buildTestConfig, openAccess } from '../../__helpers/shared/buildTestConfig.js';

export default buildTestConfig({
  collections: [
    { slug: 'users', auth: true, access: openAccess, fields: [] },
    {
      slug: 'memberships',
      access: openAccess,
      fields: [
        { name: 'user', type: 'relationship', relationTo: 'users', required: true },
        { name: 'role', type: 'text', required: true },
      ],
    },
    {
      slug: 'ledgers',
      access: { read: allow('finance') },
      fields: [{ name: 'title', type: 'text' }],
    },
  ],
  plugins: [
    rolesPlugin({
      roles: ['admin', 'member', 'finance'],
      resolveRoles: async (req) => {
        if (!req.user) return [];
        const { docs } = await req.frogbot.find({
          collection: 'memberships',
          where: { user: { equals: req.user.id } },
          overrideAccess: true,
          depth: 0,
          limit: 100,
          pagination: false,
          req,
        });

        return docs.map((membership) => membership.role as RoleSlug);
      },
    }),
  ],
});

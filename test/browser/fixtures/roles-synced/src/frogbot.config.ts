import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { createOkta } from '@frogbotai/piece-okta';
import { rolesPlugin } from '@frogbotai/plugin-roles';
import { buildConfig, completeSignIn } from 'frogbot';

import { handMadeEmail, syncedEmail } from '../shared';

export default buildConfig({
  secret: process.env.FROGBOT_SECRET || 'browser-roles-synced-secret',
  db: sqliteAdapter({ client: { url: process.env.DATABASE_URL || 'file:./frogbot.db' } }),
  typescript: { autoGenerate: false },
  admin: { avatar: 'default', importMap: { autoGenerate: false } },
  collections: [
    {
      slug: 'users',
      access: { create: () => true },
      auth: {
        signIn: [
          createOkta({
            issuer: 'https://acme.okta.com',
            oauth: { clientId: 'browser-client', clientSecret: 'browser-client-secret' },
            claims: ['groups'],
          }),
        ],
      },
      fields: [],
    },
  ],
  plugins: [
    rolesPlugin({
      roles: ['admin', 'member', 'finance'],
      fromClaims: {
        okta: ({ claims }) =>
          claims.groups?.includes('app-admins') ? ['admin', 'member'] : ['member'],
      },
    }),
  ],
  endpoints: [
    {
      path: '/browser/seed',
      method: 'post',
      handler: async (req) => {
        await completeSignIn({
          req,
          collectionSlug: 'users',
          method: 'okta',
          email: syncedEmail,
          claims: { groups: ['app-users', 'app-admins'] },
          returnTo: '/',
        });

        const found = await req.frogbot.find({
          collection: 'users',
          where: { email: { in: [syncedEmail, handMadeEmail] } },
          overrideAccess: true,
          req,
        });

        const handMade =
          found.docs.find(({ email }) => email === handMadeEmail) ??
          (await req.frogbot.create({
            collection: 'users',
            data: { email: handMadeEmail, password: 'contractor-password', roles: ['member'] },
            overrideAccess: true,
            req,
          }));

        const synced = found.docs.find(({ email }) => email === syncedEmail);

        return Response.json({ synced: synced?.id, handMade: handMade.id });
      },
    },
  ],
});

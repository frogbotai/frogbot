import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { twoFactorPlugin } from '@frogbotai/plugin-two-factor';
import { buildConfig, definePiece } from 'frogbot';
import { z } from 'zod';

import { firstUserEmail, firstUserFields, signInOnly } from '../shared';

const port = process.env.PORT || 3000;
const serverURL = `http://localhost:${port}`;

const crossOriginProviderURL = `http://127.0.0.1:${port}/api/browser`;

const stub = definePiece({
  slug: 'stub',
  label: 'Stub',
  auth: z.object({ access_token: z.string() }),
  client: ({ auth }: { auth: unknown }) => auth,
  oauth: {
    authorizationUrl: `${crossOriginProviderURL}/authorize`,
    tokenUrl: `${crossOriginProviderURL}/token`,
    scopes: { catalog: { email: 'email' }, defaults: ['email'] },
    pkce: true,
    toAuth: ({ tokens }) => ({ access_token: tokens.access_token }),
    account: ({ tokens }) =>
      Promise.resolve({
        id: 'stub-account',
        label: 'Stub account',
        email: (tokens.access_token ?? '').slice('fresh:'.length),
      }),
  },
  actions: [],
})({ oauth: { clientId: 'browser-client', clientSecret: 'browser-client-secret' } });

let linkedCount = 0;

const withFields = process.env.SIGN_IN_SETUP === firstUserFields;

const linked = definePiece({
  slug: 'linked',
  label: 'Linked',
  auth: z.object({ access_token: z.string() }),
  client: ({ auth }: { auth: unknown }) => auth,
  oauth: {
    authorizationUrl: `${crossOriginProviderURL}/authorize`,
    tokenUrl: `${crossOriginProviderURL}/token`,
    scopes: { catalog: { email: 'email' }, defaults: ['email'] },
    toAuth: ({ tokens }) => ({ access_token: tokens.access_token }),
    account: ({ tokens }) => {
      const name = (tokens.access_token ?? '').slice('fresh:'.length);

      return Promise.resolve({ id: name, label: name, email: `${name}@linked.test` });
    },
  },
  actions: [],
})({ oauth: { clientId: 'linked-client', clientSecret: 'linked-client-secret' } });

export default buildConfig({
  secret: process.env.FROGBOT_SECRET || 'browser-sign-in-secret',
  serverURL,
  db: sqliteAdapter({ client: { url: process.env.DATABASE_URL || 'file:./frogbot.db' } }),
  typescript: { autoGenerate: false },
  admin: { avatar: 'default', importMap: { autoGenerate: false } },
  plugins: [
    twoFactorPlugin({
      issuer: 'Sign-in Lab',
      canReset: ({ req }) => Boolean(req.user),
      require: ({ user }) =>
        withFields ? user.role === 'owner' : Boolean(user.email?.startsWith('required-')),
    }),
  ],
  connections: [{ piece: linked, oauth: true }],
  collections: [
    {
      slug: 'users',
      auth: {
        signIn: [stub],
        ...(process.env.SIGN_IN_SETUP === signInOnly
          ? { disableLocalStrategy: { enableFields: true as const } }
          : {}),
      },
      fields: [
        {
          type: 'row',
          admin: { condition: () => false },
          fields: [{ name: 'nickname', type: 'text' }],
        },
        {
          type: 'row',
          fields: [
            { name: 'role', type: 'select', required: withFields, options: ['owner', 'member'] },
          ],
        },
        { name: 'bio', type: 'textarea' },
      ],
    },
  ],
  endpoints: [
    {
      path: '/browser/authorize',
      method: 'get',
      handler: (req) => {
        const params = new URL(req.url!).searchParams;
        const callback = new URL(params.get('redirect_uri')!);

        callback.searchParams.set('state', params.get('state')!);

        callback.searchParams.set(
          'code',
          params.get('client_id') === 'linked-client' ? `account-${++linkedCount}` : firstUserEmail,
        );

        return Response.redirect(callback, 302);
      },
    },
    {
      path: '/browser/token',
      method: 'post',
      handler: async (req) => {
        const params = new URLSearchParams(await req.text!());

        return Response.json({ access_token: `fresh:${params.get('code')}` });
      },
    },
  ],
});

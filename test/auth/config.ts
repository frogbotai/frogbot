import { type CollectionConfig, completeSignIn, enableSignIn } from 'frogbot';
import { getFieldsToSign, jwtSign } from 'payload';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import {
  cappedSlug,
  coordinatedSlug,
  hookedSlug,
  minterSlug,
  seenByHooks,
  shortSlug,
  signInOnlySlug,
  strippingSlug,
  usersSlug,
} from './shared.js';

const Users: CollectionConfig = {
  slug: usersSlug,
  auth: true,
  access: openAccess,
  fields: [
    { name: 'name', type: 'text' },
    { name: 'role', type: 'select', options: ['admin', 'member'], defaultValue: 'member' },
  ],
};

const Capped: CollectionConfig = {
  slug: cappedSlug,
  auth: { maxSessionAge: 60, tokenExpiration: 60 },
  access: openAccess,
  fields: [],
};

const Coordinated = enableSignIn({ ...Capped, slug: coordinatedSlug });

const Short: CollectionConfig = {
  ...Capped,
  slug: shortSlug,
  auth: { maxSessionAge: 60, tokenExpiration: 30 },
};

const Hooked: CollectionConfig = {
  ...Capped,
  slug: hookedSlug,
  hooks: {
    afterRefresh: [
      ({ exp, token }) => {
        seenByHooks.push({ hook: 'afterRefresh', exp, token });
      },
    ],
    afterOperation: [
      ({ operation, result }) => {
        if (operation === 'refresh') {
          seenByHooks.push({
            hook: 'afterOperation',
            exp: result.exp,
            token: result.refreshedToken,
          });
        }

        return result;
      },
    ],
  },
};

const Stripping: CollectionConfig = {
  ...Capped,
  slug: strippingSlug,
  hooks: {
    afterOperation: [
      ({ operation, result }) => {
        if (operation !== 'refresh') return result;
        const { refreshedToken: _refreshedToken, ...rest } = result;

        return rest;
      },
    ],
  },
};

const Minter: CollectionConfig = {
  ...Capped,
  slug: minterSlug,
  hooks: {
    refresh: [
      async ({ args: { collection, req }, user }) => {
        const { exp, token } = await jwtSign({
          fieldsToSign: getFieldsToSign({
            collectionConfig: collection.config,
            email: user.email as string,
            sid: req.user?._sid,
            user,
          }),
          secret: req.payload.secret,
          tokenExpiration: 7200,
        });

        return { exp, refreshedToken: token, setCookie: true, user };
      },
    ],
  },
};

const SignInOnly = enableSignIn({
  slug: signInOnlySlug,
  auth: { disableLocalStrategy: { enableFields: true }, maxSessionAge: 60, tokenExpiration: 60 },
  access: openAccess,
  fields: [],
  endpoints: [
    {
      path: '/vouched',
      method: 'post',
      handler: async (req) => {
        const { email } = (await req.json!()) as { email: string };

        return completeSignIn({
          req,
          collectionSlug: signInOnlySlug,
          method: 'vouched',
          email,
          returnTo: '/',
        });
      },
    },
  ],
});

export default await buildTestConfig({
  collections: [Users, Capped, Coordinated, Short, Hooked, Stripping, Minter, SignInOnly],
});

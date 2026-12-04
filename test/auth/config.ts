import { type CollectionConfig, enableSignIn } from 'frogbot';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import {
  cappedSlug,
  coordinatedSlug,
  hookedSlug,
  seenByHooks,
  shortSlug,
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

export default await buildTestConfig({
  collections: [Users, Capped, Coordinated, Short, Hooked, Stripping],
});

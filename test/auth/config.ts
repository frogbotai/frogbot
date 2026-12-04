import { type CollectionConfig, enableSignIn } from 'frogbot';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import { cappedSlug, coordinatedSlug, usersSlug } from './shared.js';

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

export default await buildTestConfig({ collections: [Users, Capped, Coordinated] });

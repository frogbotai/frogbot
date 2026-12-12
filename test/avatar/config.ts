import { avatarField, type CollectionConfig } from 'frogbot';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import { filesSlug, membersSlug, staffSlug, staticDir, usersSlug } from './shared.js';

const Users: CollectionConfig = {
  slug: usersSlug,
  auth: true,
  access: {
    ...openAccess,
    update: ({ req, id }) => req.user?.collection === usersSlug && req.user.id === id,
  },
  fields: [{ name: 'name', type: 'text' }, avatarField()],
};

const Members: CollectionConfig = {
  slug: membersSlug,
  auth: true,
  access: openAccess,
  fields: [{ name: 'name', type: 'text' }],
};

const Staff: CollectionConfig = {
  slug: staffSlug,
  auth: true,
  access: openAccess,
  fields: [avatarField({ access: { read: () => false } })],
};

const Files: CollectionConfig = {
  slug: filesSlug,
  file: true,
  upload: { staticDir },
  access: openAccess,
  fields: [],
};

export default await buildTestConfig({ collections: [Users, Members, Staff, Files] });

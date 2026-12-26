import type { CollectionConfig } from 'frogbot';

import { buildTestConfig, openAccess } from '../../__helpers/shared/buildTestConfig.js';
import { usersSlug, vm } from './shared.js';

const Users: CollectionConfig = {
  slug: usersSlug,
  auth: true,
  access: openAccess,
  fields: [],
};

const Chats: CollectionConfig = { slug: 'chats', chat: true, access: openAccess, fields: [] };

export default await buildTestConfig({ collections: [Users, Chats], vm });

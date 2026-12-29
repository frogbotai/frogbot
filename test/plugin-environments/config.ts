import { environmentsPlugin } from '@frogbotai/plugin-environments';
import type { CollectionConfig } from 'frogbot';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import { environments, forge, usersSlug, vm } from './shared.js';

const Users: CollectionConfig = {
  slug: usersSlug,
  auth: true,
  access: openAccess,
  fields: [],
};

export default await buildTestConfig({
  collections: [Users],
  admin: { user: usersSlug },
  connections: [
    { piece: forge, secret: true },
    { piece: forge, secret: true, app: 'bot' },
  ],
  vm,
  plugins: [environmentsPlugin({ environments })],
});

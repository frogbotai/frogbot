import { environmentsPlugin } from '@frogbotai/plugin-environments';

import { buildTestConfig, openAccess } from '../../__helpers/shared/buildTestConfig.js';
import { usersSlug, vm } from '../shared.js';

export const staff = 'staff';

export default await buildTestConfig({
  collections: [usersSlug, staff].map((slug) => ({
    slug,
    auth: true,
    access: openAccess,
    fields: [],
  })),
  admin: { user: usersSlug },
  vm,
  plugins: [environmentsPlugin({ saved: true })],
});

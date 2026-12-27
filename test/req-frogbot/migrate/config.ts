import { buildTestConfig, openAccess } from '../../__helpers/shared/buildTestConfig.js';

export default buildTestConfig({
  collections: [
    {
      slug: 'notes',
      access: openAccess,
      fields: [{ name: 'title', type: 'text' }],
    },
  ],
});

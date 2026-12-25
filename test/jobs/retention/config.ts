import type { CollectionConfig } from 'frogbot';
import { retentionTask } from 'frogbot/jobs';

import { buildTestConfig, openAccess } from '../../__helpers/shared/buildTestConfig.js';

const Events: CollectionConfig = {
  slug: 'events',
  access: openAccess,
  trash: true,
  hooks: {
    beforeDelete: [
      async ({ id, req }) => {
        const { label } = await req.frogbot.findByID({
          collection: 'events',
          id,
          overrideAccess: true,
          req,
          trash: true,
        });

        if (String(label).startsWith('stuck')) throw new Error(`can't delete ${String(label)}`);
      },
    ],
  },
  fields: [
    { name: 'label', type: 'text' },
    { name: 'happenedAt', type: 'date', required: true },
  ],
};

export default await buildTestConfig({
  collections: [Events],
  jobs: {
    tasks: [
      retentionTask({ collection: 'events', dateField: 'happenedAt', retention: { days: 30 } }),
    ],
  },
});

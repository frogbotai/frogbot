import type { CollectionConfig } from 'frogbot';
import { retentionTask } from 'frogbot/jobs';

import { buildTestConfig, openAccess } from '../../__helpers/shared/buildTestConfig.js';

const Events: CollectionConfig = {
  slug: 'events',
  access: openAccess,
  trash: true,
  hooks: {
    beforeOperation: [
      ({ args, operation }) =>
        operation === 'delete'
          ? { ...args, where: { and: [args.where, { label: { not_equals: 'kept by a hook' } }] } }
          : args,
    ],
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
    afterDelete: [
      async ({ doc, req }) => {
        if (doc.label !== 'thread') return;

        await req.frogbot.delete({
          collection: 'events',
          where: { label: { equals: 'reply' } },
          overrideAccess: true,
          req,
        });
      },
    ],
  },
  fields: [
    { name: 'label', type: 'text' },
    { name: 'happenedAt', type: 'date', required: true },
  ],
};

const Reports: CollectionConfig = {
  slug: 'reports',
  access: openAccess,
  fields: [{ name: 'event', type: 'relationship', relationTo: 'events', required: true }],
};

export default await buildTestConfig({
  collections: [Events, Reports],
  jobs: {
    tasks: [
      retentionTask({ collection: 'events', dateField: 'happenedAt', retention: { days: 30 } }),
    ],
  },
});

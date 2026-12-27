import type { JobsConfig } from '../../packages/frogbot/dist/jobs/types.js';
import { testStepLog } from './stepLog.js';

const extendedCollection: JobsConfig['jobsCollectionOverrides'] = ({ defaultJobsCollection }) => ({
  ...defaultJobsCollection,
  defaultPopulate: { queue: true },
  forceSelect: { queue: true },
  hooks: {
    ...defaultJobsCollection.hooks,
    afterRead: [
      ...(defaultJobsCollection.hooks?.afterRead ?? []),
      ({ doc }) => ({ ...doc, hooked: true }),
    ],
  },
  fields: [
    ...defaultJobsCollection.fields.map((field) =>
      field.type === 'tabs'
        ? {
            ...field,
            tabs: field.tabs.map((tab) => ({
              ...tab,
              fields: tab.fields.map((child) =>
                child.type === 'array' && child.name === 'log'
                  ? {
                      ...child,
                      fields: [
                        ...child.fields,
                        { name: 'note', type: 'text' as const },
                        { name: 'tags', type: 'text' as const, hasMany: true },
                        {
                          name: 'parts',
                          type: 'array' as const,
                          fields: [{ name: 'amount', type: 'number' as const }],
                        },
                      ],
                    }
                  : child,
              ),
            })),
          }
        : field,
    ),
    { name: 'priority', type: 'number' as const },
    { name: 'labels', type: 'text' as const, hasMany: true },
  ],
});

testStepLog({ collection: extendedCollection });

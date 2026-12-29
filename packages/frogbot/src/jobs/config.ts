import type { Field, JobsConfig as PayloadJobsConfig } from 'payload';

import {
  fromPayloadJobsCollection,
  toPayloadJobs,
  toPayloadJobsCollection,
} from '../seams/config.js';
import { deleteOrphanJobs } from './orphans.js';
import { withJobRun } from './run.js';
import type { JobsConfig } from './types.js';
import { sweepWaitpoints } from './waitpoints/operations.js';
import type { WaitpointOptions } from './waitpoints/types.js';
import { LAST_WAIT_DATE } from './waitpoints/waitFor.js';
import { wrapWorkflow } from './waitpoints/workflow.js';

export const WAITPOINT_SWEEP_TASK_SLUG = 'frogbot-sweep-waitpoints';

const DEFAULT_WAITPOINT_EXPIRY = 7 * 24 * 60 * 60 * 1000;
const MAX_WAITPOINT_EXPIRY = 30 * 24 * 60 * 60 * 1000;

function removeOwnedFields(fields: Field[]): Field[] {
  return fields.flatMap((field): Field[] => {
    if ('name' in field && field.name) {
      return ['jobId', 'waitpoint'].includes(field.name) ? [] : [field];
    }

    if ('fields' in field) return [{ ...field, fields: removeOwnedFields(field.fields) }];

    if (field.type === 'tabs') {
      return [
        {
          ...field,
          tabs: field.tabs.map((tab) =>
            'name' in tab && tab.name ? tab : { ...tab, fields: removeOwnedFields(tab.fields) },
          ),
        },
      ];
    }

    return [field];
  });
}

export function resolveJobsConfig(jobs: JobsConfig = {}): PayloadJobsConfig & {
  waitpoints: WaitpointOptions;
} {
  if (jobs.tasks?.some(({ slug }) => slug === WAITPOINT_SWEEP_TASK_SLUG)) {
    throw new Error(
      `[frogbot] Job task slug '${WAITPOINT_SWEEP_TASK_SLUG}' is reserved for durable waits.`,
    );
  }

  const waitpoints = {
    defaultExpiresIn: jobs.waitpoints?.defaultExpiresIn ?? DEFAULT_WAITPOINT_EXPIRY,
    maxExpiresIn: jobs.waitpoints?.maxExpiresIn ?? MAX_WAITPOINT_EXPIRY,
  };

  for (const [name, value] of Object.entries(waitpoints)) {
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new Error(
        `FrogBot jobs.waitpoints.${name} must be a positive integer in milliseconds.`,
      );
    }
  }

  if (waitpoints.defaultExpiresIn > waitpoints.maxExpiresIn) {
    throw new Error('FrogBot jobs.waitpoints.defaultExpiresIn must not exceed maxExpiresIn.');
  }

  if (Date.now() + waitpoints.maxExpiresIn > Date.parse(LAST_WAIT_DATE)) {
    throw new Error(
      `FrogBot jobs.waitpoints.maxExpiresIn must keep expiry on or before ${LAST_WAIT_DATE}.`,
    );
  }

  const fields: Field[] = [
    { name: 'jobId', type: 'text', required: false },
    {
      name: 'waitpoint',
      type: 'json',
      hidden: true,
      access: { create: () => false, read: () => false, update: () => false },
      admin: { hidden: true },
    },
  ];

  return {
    ...toPayloadJobs(jobs),
    waitpoints,
    workflows: jobs.workflows?.map((workflow) => wrapWorkflow({ workflow, config: waitpoints })),
    tasks: [
      ...(toPayloadJobs(jobs).tasks ?? []),
      {
        slug: WAITPOINT_SWEEP_TASK_SLUG,
        interfaceName: 'TaskFrogBotSweepWaitpoints',
        schedule: [{ cron: '* * * * *', queue: 'default' }],
        handler: async ({ req }) => {
          await deleteOrphanJobs({ req });
          await sweepWaitpoints({ req });

          return { output: {} };
        },
      },
    ],
    jobsCollectionOverrides: ({ defaultJobsCollection }) => {
      const collection = jobs.jobsCollectionOverrides
        ? toPayloadJobsCollection(
            jobs.jobsCollectionOverrides({
              defaultJobsCollection: fromPayloadJobsCollection(defaultJobsCollection),
            }),
          )
        : defaultJobsCollection;

      return {
        ...collection,
        fields: [...removeOwnedFields(collection.fields), ...fields],
        endpoints:
          collection.endpoints &&
          collection.endpoints.map((endpoint) =>
            endpoint.path === '/run' && endpoint.method === 'get'
              ? {
                  ...endpoint,
                  handler: (req) =>
                    withJobRun({ payload: req.payload, run: async () => endpoint.handler(req) }),
                }
              : endpoint,
          ),
      };
    },
  };
}

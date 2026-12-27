import { expectTypeOf } from 'vitest';

import type { TaskConfig, WorkflowConfig } from '../../../../packages/frogbot/src/jobs/types.js';
import type { FrogBotRequest } from '../../../../packages/frogbot/src/types/request.js';

export const documentedTask: TaskConfig<{ input: object; output: object }> = {
  slug: 'schedule-hooks',
  handler: () => ({ output: {} }),
  schedule: [
    {
      cron: '0 6 * * *',
      queue: 'reports',
      hooks: {
        beforeSchedule: async (args) => {
          expectTypeOf(args.req).toEqualTypeOf<FrogBotRequest>();

          const result = await args.defaultBeforeSchedule(args);

          return { ...result, input: { region: 'us' } };
        },
        afterSchedule: async (args) => {
          expectTypeOf(args.req).toEqualTypeOf<FrogBotRequest>();

          await args.defaultAfterSchedule(args);
        },
      },
    },
  ],
};

export const narrowingWorkflow: WorkflowConfig = {
  slug: 'schedule-narrowing',
  handler: () => undefined,
  schedule: [
    {
      cron: '0 6 * * *',
      queue: 'reports',
      hooks: {
        afterSchedule: (args) => {
          if (args.status === 'error') expectTypeOf(args.error).toEqualTypeOf<Error>();
          if (args.status === 'success') expectTypeOf(args.job.id).toEqualTypeOf<number | string>();
        },
      },
    },
  ],
};

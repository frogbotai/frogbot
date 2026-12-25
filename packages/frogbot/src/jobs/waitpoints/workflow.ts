import type { WorkflowConfig as PayloadWorkflowConfig } from 'payload';
import { dynamicImport } from 'payload';

import { toPayloadWorkflow } from '../../seams/config.js';
import { asAttachedInlineTask, asAttachedRequest } from '../../seams/request.js';
import { getJobRunContext } from '../run.js';
import type { JobsConfig, WorkflowHandler } from '../types.js';
import { createSteps } from './steps.js';
import type { WaitpointOptions } from './types.js';
import { createWaitFor } from './waitFor.js';

async function importWorkflowHandler(path: string): Promise<WorkflowHandler> {
  const [modulePath, exportName] = path.split('#');
  const module = await dynamicImport<Record<string, unknown>>(modulePath);
  const handler = (exportName && module[exportName]) || module.default || module;

  if (typeof handler !== 'function') {
    throw new Error(`FrogBot workflow handler '${path}' does not export a function.`);
  }

  return handler as WorkflowHandler;
}

export function wrapWorkflow({
  workflow,
  config,
}: {
  workflow: NonNullable<JobsConfig['workflows']>[number];
  config: WaitpointOptions;
}): PayloadWorkflowConfig {
  const handler = workflow.handler;

  if (typeof handler !== 'function' && typeof handler !== 'string') {
    return toPayloadWorkflow(workflow);
  }

  return {
    ...toPayloadWorkflow(workflow),
    handler: async (args) => {
      const run = typeof handler === 'string' ? await importWorkflowHandler(handler) : handler;
      const { waitFor, isWaiting, getReArm } = createWaitFor({ ...args, config });
      const inlineTask = asAttachedInlineTask(args.inlineTask);
      const { foreach, parallel } = createSteps({ job: args.job, inlineTask });

      try {
        await run({
          ...args,
          inlineTask,
          req: asAttachedRequest(args.req),
          waitFor,
          foreach,
          parallel,
        });
      } catch (error) {
        if (!isWaiting(error)) throw error;

        const context = getJobRunContext();

        if (!context || context.payload !== args.req.payload) {
          throw new Error('FrogBot workflow waits require an active jobs run for this runtime.');
        }

        context.rearm.set(args.job.id, getReArm());
      }
    },
  };
}

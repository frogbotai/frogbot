import type { Job } from 'payload';
import { afterAll, beforeAll, expect, it } from 'vitest';

import type { WorkflowHandler } from '../../packages/frogbot/dist/jobs/types.js';
import { bootJobsFixture } from './fixture.js';

const orders: Record<string, string[]> = {
  A: ['x', 'a1', 'a2', 'a3', 'y'],
  B: ['y', 'b1', 'b2', 'b3', 'b4', 'x'],
};

const ran: string[] = [];
const outputs: { name: string; step: string; output: unknown }[] = [];

const handler: WorkflowHandler = async ({ inlineTask, job }) => {
  const { name } = job.input as { name: string };

  for (const step of orders[name]) {
    const output = await inlineTask(step, {
      task: () => {
        ran.push(`${name}:${step}`);

        return { output: { name, step } };
      },
    });

    outputs.push({ name, output, step });
  }
};

let fixture: Awaited<ReturnType<typeof bootJobsFixture>>;

beforeAll(async () => {
  fixture = await bootJobsFixture({ jobs: { workflows: [{ slug: 'steps', handler }] } });
}, 60_000);

afterAll(async () => fixture?.shutdown());

it.each([false, true])(
  'jobs claimed together keep their own steps (sequential: %s)',
  async (sequential) => {
    const queue = `batch-${sequential}`;
    const ids: Record<string, number | string> = {};

    ran.length = 0;
    outputs.length = 0;

    for (const name of Object.keys(orders)) {
      const { id } = await fixture.frogbot.jobs.queue({
        workflow: 'steps',
        input: { name },
        overrideAccess: true,
        queue,
      });

      ids[name] = id;
    }

    await fixture.frogbot.jobs.run({
      limit: 2,
      overrideAccess: true,
      queue,
      sequential,
      silent: true,
    });

    for (const [name, steps] of Object.entries(orders)) {
      const { log } = (await fixture.payload.findByID({
        collection: 'payload-jobs',
        id: ids[name],
        overrideAccess: true,
      })) as Job;

      expect(log?.map(({ taskID }) => taskID)).toEqual(steps);
      expect(ran.filter((step) => step.startsWith(name))).toEqual(
        steps.map((step) => `${name}:${step}`),
      );
    }

    expect(outputs).toHaveLength(orders.A.length + orders.B.length);

    for (const { name, output, step } of outputs) expect(output).toEqual({ name, step });
  },
);

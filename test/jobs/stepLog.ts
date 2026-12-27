import { type DrizzleAdapter, updateJobs as payloadUpdateJobs } from '@payloadcms/drizzle';
import type { Job } from 'payload';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { JobsConfig, WorkflowHandler } from '../../packages/frogbot/dist/jobs/types.js';
import { adapterName, bootJobsFixture, type FrogBotJob } from './fixture.js';

type Snapshot = {
  calls: string[];
  job: unknown;
  rows: unknown[];
  results: unknown[];
  taskStatus: unknown;
};

type Scenario = (args: {
  calls: string[];
  results: unknown[];
  fail: (key: string) => void;
}) => WorkflowHandler;

type StepRow = { [column: string]: unknown; _order: number; taskID: string };

function random(seed: number) {
  let state = seed;

  return (limit: number) => {
    state = (state * 1103515245 + 12345) % 2147483648;

    return Math.floor((state / 2147483648) * limit);
  };
}

function randomOutput(pick: ReturnType<typeof random>, depth = 0): unknown {
  const leaves = [null, '', 'é🐸"\\\n', 0, -1.5, true, [], {}, undefined, new Date(0)];

  if (depth > 2 || pick(3) === 0) return leaves[pick(leaves.length)];

  return pick(2)
    ? Array.from({ length: pick(4) }, () => randomOutput(pick, depth + 1) ?? null)
    : Object.fromEntries(
        Array.from({ length: pick(4) }, (_, index) => [
          `z${9 - index}`,
          randomOutput(pick, depth + 1),
        ]),
      );
}

export function testStepLog({
  transactions = false,
  collection,
}: {
  transactions?: boolean;
  collection?: JobsConfig['jobsCollectionOverrides'];
} = {}) {
  describe.skipIf(adapterName === 'mongodb')(`workflow step log: ${adapterName}`, () => {
    let fixture: Awaited<ReturnType<typeof bootJobsFixture>>;
    let handler: WorkflowHandler;
    let usePayload = false;
    let steps = 0;
    let mismatches: unknown[] = [];

    const database = () => fixture.payload.db as unknown as DrizzleAdapter;

    async function readJob(id: number | string, req?: object): Promise<FrogBotJob> {
      const { docs } = await fixture.payload.db.find<FrogBotJob>({
        collection: 'payload-jobs',
        joins: false,
        limit: 1,
        pagination: false,
        req,
        where: { id: { equals: id } },
      });

      return docs[0];
    }

    const setJob = async (id: number | string, data: Record<string, unknown>) => {
      const db = database();

      await db.execute({
        db: db.drizzle,
        raw: `update payload_jobs set ${Object.entries(data)
          .map(([key, value]) => `${key} = '${String(value)}'`)
          .join(', ')} where id = ${Number(id)}`,
      });
    };

    beforeAll(async () => {
      fixture = await bootJobsFixture({
        transactions,
        jobs: {
          workflows: [{ slug: 'steps', retries: 5, handler: (args) => handler(args) }],
          ...(collection ? { jobsCollectionOverrides: collection } : {}),
        },
      });

      const { db } = fixture.payload;
      const updateJobs = db.updateJobs.bind(db);

      db.updateJobs = async (args) => {
        const { log } = args.data;
        const isStep = Boolean(log && typeof log === 'object' && '$push' in log);

        if (!isStep || args.data.updatedAt !== null) return updateJobs(args);

        steps++;

        if (usePayload) return payloadUpdateJobs.call(database(), args);

        const jobs = await updateJobs(args);
        const job = jobs?.[0];

        if (job) {
          const full = await readJob(job.id, args.req);
          const { log: entries, ...row } = job;
          const { log: fullEntries, ...fullRow } = full;

          try {
            expect(entries).toStrictEqual(fullEntries?.slice(0, entries?.length));
            expect(row).toStrictEqual(fullRow);
          } catch (error) {
            mismatches.push(error);
          }
        }

        return jobs;
      };
    });

    afterAll(async () => fixture?.shutdown());

    async function play({
      scenario,
      runs,
      payload,
      between,
    }: {
      scenario: Scenario;
      runs: number;
      payload: boolean;
      between?: () => Promise<void>;
    }): Promise<Snapshot> {
      const calls: string[] = [];
      const results: unknown[] = [];
      const failed = new Set<string>();

      const fail = (key: string) => {
        if (failed.has(key)) return;

        failed.add(key);

        throw new Error(`${key} failed`);
      };

      usePayload = payload;
      steps = 0;
      mismatches = [];
      handler = scenario({ calls, results, fail });

      const { id } = await fixture.frogbot.jobs.queue({
        workflow: 'steps',
        input: {},
        overrideAccess: true,
      });

      for (let index = 0; index < runs; index++) {
        if (index) await between?.();

        await fixture.frogbot.jobs.runByID({ id, silent: true, overrideAccess: true });
      }

      expect(steps).toBeGreaterThan(0);
      expect(mismatches).toEqual([]);

      const { completedAt, waitUntil, processingUntil, processingToken, error, waitpoint, ...job } =
        await readJob(id);

      const table = database().tables.payload_jobs_log;
      const rows = (await (database().drizzle as unknown as SelectDatabase)
        .select()
        .from(table)) as StepRow[];

      const own = rows
        .filter((row) => row._parentID === id)
        .sort((a, b) => a._order - b._order)
        .map(({ id: _id, _uuid, _parentID, executedAt, completedAt: done, ...row }) => ({
          ...row,
          dated: [Boolean(executedAt), Boolean(done)],
        }));

      const doc = await fixture.payload.findByID({
        collection: 'payload-jobs',
        id,
        overrideAccess: true,
      });

      return {
        calls,
        results,
        rows: own,
        taskStatus: doc.taskStatus,
        job: {
          ...job,
          id: undefined,
          createdAt: undefined,
          updatedAt: undefined,
          log: undefined,
          waitpoint: { ...(waitpoint as object), jobId: undefined },
          completed: Boolean(completedAt),
          waiting: Boolean(waitUntil),
          leased: Boolean(processingUntil) || Boolean(processingToken),
          error: error && {
            ...error,
            message: String((error as { message?: string }).message).replace(`Job ${id}`, 'Job'),
            stack: undefined,
          },
        },
      };
    }

    type SelectDatabase = { select(): { from(table: unknown): Promise<unknown[]> } };

    async function compare(args: Omit<Parameters<typeof play>[0], 'payload'>) {
      const before = await play({ ...args, payload: true });
      const after = await play({ ...args, payload: false });

      expect(after).toStrictEqual(before);

      return after;
    }

    it('retries only the failed step and those after it', async () => {
      const { calls, rows, job } = await compare({
        runs: 3,
        scenario:
          ({ calls, results, fail }) =>
          async ({ foreach }) => {
            results.push(
              await foreach('sync', [1, 2, 3, 4, 5], {
                key: (n) => n,
                retries: 2,
                task: ({ item }) => {
                  calls.push(String(item));

                  if (item === 3 || item === 5) fail(String(item));

                  return { output: { item } };
                },
              }),
            );
          },
      });

      expect(calls).toEqual(['1', '2', '3', '3', '4', '5', '5']);
      expect(rows).toHaveLength(7);
      expect(job).toMatchObject({ completed: true, hasError: false });
    });

    it.each([
      { cancel: 'through the API', stored: 2 },
      { cancel: 'with the lease still held', stored: 3 },
    ])('stops after a step cancelled $cancel', async ({ stored }) => {
      const { calls, rows, job } = await compare({
        runs: 2,
        scenario:
          ({ calls }) =>
          async ({ job, foreach }) => {
            await foreach('sync', [1, 2, 3, 4, 5], {
              key: (n) => n,
              task: async ({ item }) => {
                calls.push(String(item));

                if (item === 3 && stored === 3) {
                  await setJob(job.id, { error: '{"cancelled":true}' });
                } else if (item === 3) {
                  await fixture.worker.jobs.cancelByID({ id: job.id, overrideAccess: true });
                }

                return { output: { item } };
              },
            });
          },
      });

      expect(calls).toEqual(['1', '2', '3']);
      expect(job).toMatchObject({ completed: false, error: { cancelled: true } });
      expect(rows).toHaveLength(stored);
    });

    it.each([
      { lost: 'another runner', data: { processing_token: 'rival' } },
      { lost: 'the clock', data: { processing_until: '2020-01-01T00:00:00.000Z' } },
    ])('writes nothing after the lease went to $lost', async ({ data }) => {
      const { calls, rows } = await compare({
        runs: 1,
        scenario:
          ({ calls }) =>
          async ({ job, foreach }) => {
            await foreach('sync', [1, 2, 3, 4], {
              key: (n) => n,
              task: async ({ item }) => {
                calls.push(String(item));

                if (item === 3) await setJob(job.id, data);

                return { output: { item } };
              },
            });
          },
      });

      expect(calls).toEqual(['1', '2', '3']);
      expect(rows).toHaveLength(2);
    });

    it('resumes after waitFor with every earlier output', async () => {
      const { calls, job } = await compare({
        runs: 4,
        between: () => new Promise((resolve) => setTimeout(resolve, 250)),
        scenario:
          ({ calls, results, fail }) =>
          async ({ foreach, waitFor }) => {
            for (const phase of ['a', 'b', 'c']) {
              results.push(
                await foreach(phase, [1, 2, 3], {
                  key: (n) => n,
                  retries: 1,
                  task: ({ item }) => {
                    calls.push(`${phase}${item}`);

                    if (phase === 'c' && item === 2) fail('c2');

                    return { output: { phase, item } };
                  },
                }),
              );

              if (phase !== 'c') {
                await waitFor(`after-${phase}`, { until: new Date(Date.now() + 150) });
              }
            }
          },
      });

      expect(calls).toEqual(['a1', 'a2', 'a3', 'b1', 'b2', 'b3', 'c1', 'c2', 'c2', 'c3']);
      expect(job).toMatchObject({ completed: true });
    });

    it('keeps null, missing, nested and large outputs', async () => {
      const outputs = [
        null,
        undefined,
        {},
        { b: 1, a: [null, { c: undefined, d: 'é🐸' }], when: new Date(0) },
        { text: 'x'.repeat(2_000_000) },
      ];

      await compare({
        runs: 2,
        scenario:
          ({ results, fail }) =>
          async ({ job, inlineTask }) => {
            for (const [index, output] of outputs.entries()) {
              results.push(
                await inlineTask(`step-${index}`, {
                  input: { index },
                  task: () => ({ output: output as object }),
                }),
              );
            }

            results.push(structuredClone(job.taskStatus));

            await inlineTask('last', {
              retries: 1,
              task: () => {
                fail('last');

                return { output: {} };
              },
            });
          },
      });
    });

    it('records parallel and nested steps once each', async () => {
      const scenario: Scenario =
        ({ results }) =>
        async ({ foreach, parallel }) => {
          results.push(
            await foreach(
              'outer',
              Array.from({ length: 12 }, (_, index) => index),
              {
                key: (n) => n,
                concurrency: 6,
                task: async ({ item }) => {
                  await new Promise((resolve) => setTimeout(resolve, (item * 7) % 5));

                  const inner = await parallel('inner', {
                    a: () => ({ output: { a: item } }),
                    b: () => ({ output: { b: item } }),
                  });

                  return { output: { inner } };
                },
              },
            ),
          );
        };

      const sorted = ({ rows, ...rest }: Snapshot) => ({
        ...rest,
        positions: (rows as StepRow[]).map((row) => row._order),
        rows: (rows as StepRow[])
          .map((row) => ({ ...row, _order: 0 }))
          .sort((a, b) => a.taskID.localeCompare(b.taskID)),
      });

      const before = await play({ scenario, runs: 1, payload: true });
      const after = await play({ scenario, runs: 1, payload: false });

      expect(sorted(after)).toEqual(sorted(before));
      expect(after.rows).toHaveLength(36);
    });

    it('sees a log edited by someone else during the run', async () => {
      await compare({
        runs: 1,
        scenario:
          ({ results }) =>
          async ({ job, foreach }) => {
            await foreach('sync', [1, 2, 3, 4, 5], {
              key: (n) => n,
              task: async ({ item }) => {
                if (item === 3 || item === 4) {
                  const { log } = await readJob(job.id);

                  await fixture.workerPayload.update({
                    collection: 'payload-jobs',
                    id: job.id,
                    overrideAccess: true,
                    data: {
                      log: (log ?? [])
                        .slice(item === 4 ? 1 : 0)
                        .map((entry) => ({ ...entry, output: { edited: item } })) as Job['log'],
                    },
                  });
                }

                results.push(structuredClone(job.taskStatus));

                return { output: { item } };
              },
            });
          },
      });
    });

    it('does not let a handler change what later steps read', async () => {
      await compare({
        runs: 1,
        scenario:
          ({ results }) =>
          async ({ job, inlineTask }) => {
            for (const step of ['a', 'b', 'c', 'd']) {
              await inlineTask(step, { task: () => ({ output: { list: [step] } }) });

              results.push(structuredClone(job.taskStatus));

              for (const { output } of Object.values(job.taskStatus?.inline ?? {})) {
                (output as { list: string[] }).list.push('changed');
              }
            }
          },
      });
    });

    it('answers as Payload does for random workflows', async () => {
      for (let seed = 1; seed <= 12; seed++) {
        await compare({
          runs: 6,
          scenario: ({ calls, results, fail }) => {
            return async ({ job, inlineTask }) => {
              const pick = random(seed * 7919);

              const step = async (
                run: typeof inlineTask,
                path: string,
                depth: number,
              ): Promise<void> => {
                const nested = depth < 2 ? pick(3) : 0;
                const fails = pick(9) === 0;
                const output = randomOutput(pick);
                const nestedSeed = pick(1000);

                results.push(
                  await run(path, {
                    input: { path, nestedSeed },
                    retries: 5,
                    task: async ({ inlineTask: child }) => {
                      calls.push(path);

                      for (let index = 0; index < nested; index++) {
                        await child(`${path}.${index}`, {
                          task: () => ({ output: { nestedSeed, index } }),
                        });
                      }

                      if (fails) fail(path);

                      return { output: output as object };
                    },
                  }),
                );
              };

              for (let index = 0; index < 8; index++) await step(inlineTask, `s${index}`, 0);

              results.push(structuredClone(job.taskStatus));
            };
          },
        });
      }
    });

    it.runIf(transactions || adapterName === 'postgres')(
      'forgets a step whose transaction did not commit',
      async () => {
        const { db } = fixture.payload;
        const commit = db.commitTransaction;

        const { rows } = await compare({
          runs: 1,
          scenario:
            ({ calls, results }) =>
            async ({ job, inlineTask }) => {
              for (const step of ['a', 'b', 'c', 'd', 'e']) {
                const run = inlineTask(step, {
                  task: () => {
                    calls.push(step);

                    if (step === 'c') {
                      db.commitTransaction = async (id) => {
                        db.commitTransaction = commit;

                        await db.rollbackTransaction(await id);

                        throw new Error('commit failed');
                      };
                    }

                    return { output: { step } };
                  },
                });

                await run.catch((error: Error) => results.push(error.message));

                results.push(structuredClone(job.taskStatus));
              }
            },
        });

        expect((rows as StepRow[]).map((row) => row.taskID)).toEqual(['a', 'b', 'd', 'e']);
      },
    );
  });
}

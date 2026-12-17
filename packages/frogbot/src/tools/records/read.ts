import { z } from 'zod';

import type { Where } from '../../types/payload.js';
import type { ClientTool, Tool, ToolCtx } from '../types.js';
import {
  collectionOf,
  idSchema,
  MAX_LIMIT,
  named,
  type RecordDoc,
  recordSource,
  type RecordToolOptions,
  type Setup,
  setup,
  untrusted,
  whereSchema,
} from './shared.js';

const draftInput = z
  .boolean()
  .optional()
  .describe(
    'true: read the latest saved version, draft or published. Leave it out for the published version. Ignored in collections without drafts.',
  );

function findInputOf(collection: Setup['collection']) {
  return z
    .object({
      collection,
      where: whereSchema.optional(),
      sort: z
        .union([z.string(), z.array(z.string())])
        .optional()
        .describe("A field name to sort by; prefix '-' for descending, such as '-createdAt'."),
      limit: z
        .number()
        .int()
        .min(1)
        .optional()
        .describe(`How many records to return. Default 10, at most ${MAX_LIMIT}.`),
      page: z.number().int().min(1).optional().describe('Which page of results. Default 1.'),
      select: z
        .record(z.string(), z.literal(true))
        .optional()
        .describe('The top-level fields to return, such as { title: true, status: true }.'),
      draft: draftInput,
    })
    .strict();
}

/**
 * The `find_records` tool: finds records in the listed collections, with `where`, `sort`, `limit`
 * (at most 100), `page` and `select`, as the run's user. Returns `{ docs, totalDocs, hasNextPage }`.
 */
export function findRecords(
  options: RecordToolOptions,
): Tool<
  ReturnType<typeof findInputOf>,
  { docs: RecordDoc[]; totalDocs: number; hasNextPage: boolean }
> {
  const { name, listed, collection } = setup('findRecords', options);

  return {
    slug: 'find_records',
    label: { en: 'Find records' },
    summary: ({ calls }) => named(calls, 'searched'),
    description: `Find records in one of these collections: ${listed}. ${untrusted}`,
    inputSchema: findInputOf(collection),
    annotations: { readOnlyHint: true, openWorldHint: false },
    approval: options.approval ?? false,
    async execute(input, ctx) {
      const result = await ctx.req.frogbot.find({
        collection: collectionOf(name, input.collection, ctx),
        depth: 0,
        limit: Math.min(input.limit ?? 10, MAX_LIMIT),
        page: input.page ?? 1,
        req: ctx.req,
        overrideAccess: ctx.overrideAccess,
        ...(input.where ? { where: input.where as Where } : {}),
        ...(input.sort ? { sort: input.sort } : {}),
        ...(input.select ? { select: input.select } : {}),
        ...(input.draft !== undefined ? { draft: input.draft } : {}),
      });

      return { docs: result.docs, totalDocs: result.totalDocs, hasNextPage: result.hasNextPage };
    },
  };
}

function getInputOf(collection: Setup['collection']) {
  return z.object({ collection, id: idSchema, draft: draftInput }).strict();
}

/** The `get_record` tool: reads one record by `id` from the listed collections, as the run's user. */
export function getRecord(
  options: RecordToolOptions,
): Tool<ReturnType<typeof getInputOf>, RecordDoc> {
  const { name, listed, collection } = setup('getRecord', options);

  return {
    slug: 'get_record',
    label: { en: 'Read record' },
    summary: ({ calls }) => named(calls, 'read'),
    description: `Read one record by id from one of these collections: ${listed}. ${untrusted}`,
    inputSchema: getInputOf(collection),
    annotations: { readOnlyHint: true, openWorldHint: false },
    approval: options.approval ?? false,
    async execute(input, ctx) {
      return ctx.req.frogbot.findByID({
        collection: collectionOf(name, input.collection, ctx),
        id: input.id,
        depth: 0,
        req: ctx.req,
        overrideAccess: ctx.overrideAccess,
        ...(input.draft !== undefined ? { draft: input.draft } : {}),
      });
    },
  };
}

function openInputOf(collection: Setup['collection']) {
  return z.object({ collection, id: idSchema, draft: draftInput }).strict();
}

const openOutput = z
  .object({
    status: z.enum(['shown', 'held', 'unavailable']),
    collection: z.string(),
    id: idSchema,
    reason: z.enum(['unsaved-changes', 'not-live', 'no-panel', 'unreadable']).optional(),
    showing: z.string().max(200).optional(),
  })
  .strict();

/**
 * What the person's browser answers an `open_record` call with: `shown` when the panel shows the
 * record; `held` when unsaved edits kept the record it shows now, named by `showing`; `unavailable`
 * when there's no record panel (`no-panel`), the call wasn't made while the person watched
 * (`not-live`), or the person can't read the record (`unreadable`, set by the server).
 */
export type OpenRecordOutput = z.output<typeof openOutput>;

/** The options `openRecord` takes. It changes nothing, so it never asks for approval. */
export type OpenRecordOptions = Pick<RecordToolOptions, 'collections'>;

const reasons: Record<OpenRecordOutput['status'], readonly (string | undefined)[]> = {
  shown: [undefined],
  held: ['unsaved-changes'],
  unavailable: ['not-live', 'no-panel', 'unreadable'],
};

/**
 * The `open_record` tool: shows the person one record from the listed collections beside the chat,
 * in Live Preview where its collection has it. The person's browser opens it and answers with what
 * it showed, so the agent learns in the same reply whether the record is in front of them. A
 * `shown` answer for a record the person can't read is saved as `unavailable`. Saving a record
 * never opens it; the agent calls this when the person should see one.
 */
export function openRecord(
  options: OpenRecordOptions,
): ClientTool<ReturnType<typeof openInputOf>, typeof openOutput> {
  const { name, listed, collection } = setup('openRecord', options);

  if ('approval' in options) {
    throw new Error('[frogbot] openRecord: unknown option `approval`; opening changes nothing.');
  }

  type Input = z.output<ReturnType<typeof openInputOf>>;

  const read = (ctx: Pick<ToolCtx, 'req' | 'overrideAccess'>, input: Input) =>
    ctx.req.frogbot.findByID({
      collection: collectionOf(name, input.collection, ctx),
      id: input.id,
      depth: 0,
      req: ctx.req,
      overrideAccess: ctx.overrideAccess,
      ...(input.draft !== undefined ? { draft: input.draft } : {}),
    });

  return {
    component: '@frogbotai/ui/chat#OpenRecordToolRender',
    slug: 'open_record',
    label: { en: 'Open record' },
    summary: ({ calls }) => {
      const shown = calls.filter(
        ({ output }) => output !== undefined && (output.status ?? 'shown') === 'shown',
      );

      if (shown.length === calls.length) return named(calls, 'opened');

      if (shown.length === 0) return named(calls, "couldn't open");

      return `opened ${shown.length} of ${calls.length} records`;
    },
    description: [
      `Show the person one record from one of these collections beside the chat, in Live Preview when its collection has one: ${listed}.`,
      "Use it when they ask to see a record, or when seeing it is the point of the answer, such as a page you just built for them. Saving a record doesn't show it.",
      "Their browser answers with `status`: `shown` when the panel shows it; `held` when unsaved edits kept the record named by `showing` on screen; `unavailable` when there is no panel to show it or they can't read it (`reason`).",
      "Unless it is `shown`, don't say the record is open: tell them its link under your answer opens it.",
    ].join(' '),
    inputSchema: openInputOf(collection),
    outputSchema: openOutput,
    ownRow: false,
    client: {
      kind: 'record-panel',
      resolve: async ({ req, input, output }) => {
        const answer = output as OpenRecordOutput;

        if (answer.status !== 'shown') return answer;

        try {
          await read({ req, overrideAccess: false }, input as Input);

          return answer;
        } catch {
          return { ...answer, status: 'unavailable', reason: 'unreadable' };
        }
      },
      validate: ({ input, output }) => {
        const call = input as Input;
        const answer = output as OpenRecordOutput;

        if (answer.collection !== call.collection || String(answer.id) !== String(call.id)) {
          return `Answer for ${call.collection} ${call.id}, the record this call opens.`;
        }

        if (!reasons[answer.status].includes(answer.reason)) {
          return `'${answer.status}' doesn't take the reason '${answer.reason ?? 'none'}'.`;
        }

        return true;
      },
    },
    sources: async (_output, ctx, input) => [
      recordSource(ctx, input.collection, await read(ctx, input)),
    ],
  };
}

function countInputOf(collection: Setup['collection']) {
  return z.object({ collection, where: whereSchema.optional() }).strict();
}

/** The `count_records` tool: counts the records in the listed collections that the run's user may read. */
export function countRecords(
  options: RecordToolOptions,
): Tool<ReturnType<typeof countInputOf>, { totalDocs: number }> {
  const { name, listed, collection } = setup('countRecords', options);

  return {
    slug: 'count_records',
    label: { en: 'Count records' },
    summary: ({ calls }) => named(calls, 'counted'),
    description: `Count the records in one of these collections: ${listed}, optionally only those that match a where query.`,
    inputSchema: countInputOf(collection),
    annotations: { readOnlyHint: true, openWorldHint: false },
    approval: options.approval ?? false,
    async execute(input, ctx) {
      return ctx.req.frogbot.count({
        collection: collectionOf(name, input.collection, ctx),
        req: ctx.req,
        overrideAccess: ctx.overrideAccess,
        ...(input.where ? { where: input.where as Where } : {}),
      });
    },
  };
}

const fieldPath = z.string().min(1);

const aggregateValue = z.union([
  z.object({ count: z.literal(true) }).strict(),
  z.object({ sum: fieldPath }).strict(),
  z.object({ avg: fieldPath }).strict(),
  z.object({ min: fieldPath }).strict(),
  z.object({ max: fieldPath }).strict(),
]);

const groupBy = z.union([
  fieldPath,
  z.object({ field: fieldPath, by: z.enum(['day', 'week', 'month', 'quarter', 'year']) }).strict(),
]);

function aggregateInputOf(collection: Setup['collection']) {
  return z
    .object({
      collection,
      values: z
        .record(z.string(), aggregateValue)
        .refine((values) => Object.keys(values).length > 0, 'Name at least one value.')
        .describe(
          "Named totals, such as { deals: { count: true }, value: { sum: 'amount' }, average: { avg: 'amount' } }. min and max also take date fields.",
        ),
      groupBy: z
        .union([groupBy, z.array(groupBy).min(1)])
        .optional()
        .describe(
          "A field to group by, such as 'stage', or a date by unit, such as { field: 'closedAt', by: 'month' }. Leave out for one total over every match.",
        ),
      where: whereSchema.optional(),
      sort: z
        .union([z.string(), z.array(z.string())])
        .optional()
        .describe(
          "A group field or value name to sort by; prefix '-' for descending, such as '-value'.",
        ),
      limit: z
        .number()
        .int()
        .min(1)
        .optional()
        .describe(`How many groups to return. Default 10, at most ${MAX_LIMIT}.`),
      page: z.number().int().min(1).optional().describe('Which page of groups. Default 1.'),
    })
    .strict();
}

export type RecordAggregate = {
  groups: { group: Record<string, unknown>; values: Record<string, unknown> }[];
  totalGroups: number;
  hasNextPage: boolean;
};

/**
 * The `aggregate_records` tool: counts, sums, averages and finds the smallest or largest value of
 * the records the run's user may read in the listed collections, optionally grouped by a field or
 * a date unit.
 */
export function aggregateRecords(
  options: RecordToolOptions,
): Tool<ReturnType<typeof aggregateInputOf>, RecordAggregate> {
  const { name, listed, collection } = setup('aggregateRecords', options);

  return {
    slug: 'aggregate_records',
    label: { en: 'Total records' },
    summary: ({ calls }) => named(calls, 'totaled'),
    description: `Count, sum, average or find the min or max of fields across the records of one of these collections: ${listed}, optionally grouped by a field or by day, week, month, quarter or year. Use it instead of finding records to add them up.`,
    inputSchema: aggregateInputOf(collection),
    annotations: { readOnlyHint: true, openWorldHint: false },
    approval: options.approval ?? false,
    async execute(input, ctx) {
      const result = await ctx.req.frogbot.aggregate({
        collection: collectionOf(name, input.collection, ctx),
        values: input.values,
        req: ctx.req,
        overrideAccess: ctx.overrideAccess,
        ...(input.groupBy
          ? {
              groupBy: input.groupBy,
              limit: Math.min(input.limit ?? 10, MAX_LIMIT),
              page: input.page ?? 1,
            }
          : {}),
        ...(input.where ? { where: input.where as Where } : {}),
        ...(input.sort ? { sort: input.sort } : {}),
      });

      return {
        groups: result.groups,
        totalGroups: result.totalDocs,
        hasNextPage: result.hasNextPage,
      };
    },
  };
}

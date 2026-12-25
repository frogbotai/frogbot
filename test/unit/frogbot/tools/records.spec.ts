import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { resolveToolApproval } from '../../../../packages/frogbot/src/tools/approval.js';
import { sanitizeToolList } from '../../../../packages/frogbot/src/tools/config/sanitize.js';
import {
  aggregateRecords,
  countRecords,
  createRecord,
  deleteRecords,
  describeCollection,
  findRecords,
  getRecord,
  openRecord,
  recordTools,
  updateRecords,
} from '../../../../packages/frogbot/src/tools/records/index.js';
import type { ToolCtx } from '../../../../packages/frogbot/src/tools/types.js';

function makeCtx({ overrideAccess = false } = {}) {
  const find = vi
    .fn()
    .mockResolvedValue({ docs: [{ id: 1, title: 'A' }], totalDocs: 1, hasNextPage: false });

  const findByID = vi.fn().mockResolvedValue({ id: 1, title: 'A' });
  const create = vi.fn().mockResolvedValue({ id: 2, title: 'B' });
  const context: Record<string, unknown> = {};
  const update = vi.fn(({ id }: { id?: number }) => {
    const written = context.frogbotChanges;

    if (Array.isArray(written)) {
      written.push({
        collection: 'tasks',
        id: 1,
        previousDoc: { id: 1, title: 'A' },
        doc: { id: 1, title: 'C' },
      });
    }

    return Promise.resolve(
      id === undefined
        ? { docs: [{ id: 1, title: 'C' }], errors: [{ id: 3, message: 'Forbidden', extra: 1 }] }
        : { id: 1, title: 'C' },
    );
  });

  const remove = vi.fn(({ id }: { id?: number }) =>
    Promise.resolve(id === undefined ? { docs: [{ id: 4 }, { id: 5 }], errors: [] } : { id: 1 }),
  );

  const count = vi.fn().mockResolvedValue({ totalDocs: 7 });
  const aggregate = vi.fn().mockResolvedValue({
    groups: [{ group: { stage: 'won' }, values: { tasks: 2 } }],
    totalDocs: 1,
    hasNextPage: false,
    page: 1,
  });

  const frogbot = {
    collections: {
      tasks: { slug: 'tasks', useAsTitle: 'title' },
      clients: { slug: 'clients' },
    },
    count,
    aggregate,
    find,
    findByID,
    create,
    update,
    delete: remove,
  };

  const ctx = {
    req: {
      frogbot,
      context,
      payload: {
        config: {},
        collections: {
          tasks: {
            config: {
              admin: { useAsTitle: 'title' },
              flattenedFields: [{ name: 'title', type: 'text', label: 'Title' }],
            },
          },
          clients: { config: {} },
        },
      },
    },
    agent: { slug: 'assistant', runId: 'run-1' },
    overrideAccess,
  } as unknown as ToolCtx;

  return { ctx, find, findByID, create, update, remove, count, aggregate };
}

const logger = { error: vi.fn() };

async function approvalOf(tool: { slug: string; approval?: unknown }, ctx: ToolCtx) {
  const { mode } = await resolveToolApproval({
    approval: tool.approval as never,
    input: {},
    req: ctx.req,
    agent: ctx.agent,
    tool: { slug: tool.slug },
    logger,
  });

  return mode;
}

describe('recordTools', () => {
  it('returns every record tool, which a tool list accepts', () => {
    const tools = recordTools({ collections: ['tasks'] });

    expect(tools.map(({ slug }) => slug)).toEqual([
      'describe_collection',
      'find_records',
      'get_record',
      'open_record',
      'count_records',
      'aggregate_records',
      'create_record',
      'update_records',
      'delete_records',
    ]);
    expect(sanitizeToolList(tools, 'Agent').map(({ slug }) => slug)).toHaveLength(9);
  });

  it('makes each tool on its own, with the same slug as in the set', () => {
    const options = { collections: ['tasks'] };

    expect(
      [
        describeCollection,
        findRecords,
        getRecord,
        openRecord,
        countRecords,
        aggregateRecords,
        createRecord,
        updateRecords,
        deleteRecords,
      ].map((make) => make(options).slug),
    ).toEqual(recordTools(options).map(({ slug }) => slug));
    expect(() => updateRecords({ collections: [] })).toThrow(
      '[frogbot] updateRecords: `collections` must list at least one',
    );
  });

  it('names the listed collections in every description', () => {
    for (const tool of recordTools({ collections: ['tasks', 'clients'] })) {
      expect(tool.description).toContain("'tasks', 'clients'");
    }
  });

  it.each([
    ['no options', undefined, 'options must be an object'],
    ['no collections', {}, '`collections` must list at least one collection slug'],
    ['empty collections', { collections: [] }, '`collections` must list at least one'],
    ['a blank slug', { collections: [' '] }, '`collections` must hold non-empty'],
    ['a repeated slug', { collections: ['tasks', 'tasks'] }, 'lists a slug twice'],
    ['an unknown option', { collections: ['tasks'], delete: true }, 'unknown option `delete`'],
    ['a bad approval', { collections: ['tasks'], approval: 'always' }, '`approval` must be'],
  ])('throws at creation on %s', (_, options, message) => {
    expect(() => recordTools(options as never)).toThrow(`[frogbot] recordTools: `);
    expect(() => recordTools(options as never)).toThrow(message);
  });

  it('accepts only a listed collection, before any query runs', () => {
    for (const tool of recordTools({ collections: ['tasks'] })) {
      const input = { collection: 'users', id: 1, data: {} };

      expect(tool.inputSchema.safeParse(input).success).toBe(false);
    }
  });

  it('turns every input schema into JSON Schema', () => {
    for (const tool of recordTools({ collections: ['tasks'] })) {
      const schema = z.toJSONSchema(tool.inputSchema);

      expect(schema).toMatchObject({
        type: 'object',
        additionalProperties: false,
        properties: { collection: { enum: ['tasks'] } },
      });
    }
  });

  it('runs each call with the run user and its access, at depth 0', async () => {
    const { ctx, find, findByID, create, update, remove } = makeCtx();
    const [, find_, get_, , , , create_, update_, delete_] = recordTools({
      collections: ['tasks'],
    });

    await find_.execute({ collection: 'tasks' }, ctx);
    await get_.execute({ collection: 'tasks', id: 1 }, ctx);
    await create_.execute({ collection: 'tasks', data: { title: 'B' } }, ctx);
    await update_.execute({ collection: 'tasks', id: 1, data: { title: 'C' } }, ctx);
    await delete_.execute({ collection: 'tasks', id: 1 }, ctx);

    const access = { req: ctx.req, overrideAccess: false, depth: 0 };
    const one = { collection: 'tasks', id: 1, ...access };

    expect(find).toHaveBeenCalledWith({ collection: 'tasks', limit: 10, page: 1, ...access });
    expect(findByID).toHaveBeenCalledWith(one);
    expect(create).toHaveBeenCalledWith({
      collection: 'tasks',
      data: { title: 'B' },
      draft: true,
      ...access,
    });
    expect(update).toHaveBeenCalledWith({ ...one, data: { title: 'C' }, draft: true });
    expect(remove).toHaveBeenCalledWith(one);
  });

  it.each([true, false])(
    'passes draft: %s to the reads as sent, and only they accept it',
    async (draft) => {
      const { ctx, find, findByID } = makeCtx();
      const [, find_, get_, open_] = recordTools({ collections: ['tasks'] });
      const access = { req: ctx.req, overrideAccess: false, depth: 0 };

      await find_.execute({ collection: 'tasks', draft }, ctx);
      await get_.execute({ collection: 'tasks', id: 1, draft }, ctx);

      await open_.client.validate?.({
        req: ctx.req,
        input: { collection: 'tasks', id: 1, draft },
        output: { collection: 'tasks', id: 1, status: 'shown' },
      });

      expect(find).toHaveBeenCalledWith({
        collection: 'tasks',
        limit: 10,
        page: 1,
        draft,
        ...access,
      });
      expect(findByID).toHaveBeenNthCalledWith(1, { collection: 'tasks', id: 1, draft, ...access });
      expect(findByID).toHaveBeenNthCalledWith(2, { collection: 'tasks', id: 1, draft, ...access });
    },
  );

  it('accepts draft only as a boolean, and only on find, get and open', () => {
    const reads = new Set(['find_records', 'get_record', 'open_record']);
    const inputs = {
      describe_collection: { collection: 'tasks' },
      find_records: { collection: 'tasks' },
      get_record: { collection: 'tasks', id: 1 },
      open_record: { collection: 'tasks', id: 1 },
      count_records: { collection: 'tasks' },
      aggregate_records: { collection: 'tasks', values: { all: { count: true } } },
      create_record: { collection: 'tasks', data: {} },
      update_records: { collection: 'tasks', id: 1, data: {} },
      delete_records: { collection: 'tasks', id: 1 },
    };

    for (const tool of recordTools({ collections: ['tasks'] })) {
      const input = inputs[tool.slug as keyof typeof inputs];

      expect(tool.inputSchema.safeParse(input).success).toBe(true);
      expect(tool.inputSchema.safeParse({ ...input, draft: true }).success).toBe(
        reads.has(tool.slug),
      );
      expect(tool.inputSchema.safeParse({ ...input, draft: 'true' }).success).toBe(false);
    }
  });

  it('describes draft to the model, and tells it after a save how to read the draft back', () => {
    const tools = recordTools({ collections: ['tasks'] });
    const [, find_, get_, open_, , , create_, update_] = tools;

    for (const tool of [find_, get_, open_]) {
      expect(z.toJSONSchema(tool.inputSchema)).toMatchObject({
        properties: {
          draft: {
            type: 'boolean',
            description:
              'true: read the latest saved version, draft or published. Leave it out for the published version. Ignored in collections without drafts.',
          },
        },
      });
    }

    for (const tool of [create_, update_]) {
      expect(tool.description).toContain(
        'To read a saved draft later, call get_record or find_records with draft: true.',
      );
    }
  });

  it('keeps a trusted run trusted', async () => {
    const { ctx, find } = makeCtx({ overrideAccess: true });

    await findRecords({ collections: ['tasks'] }).execute({ collection: 'tasks' }, ctx);

    expect(find).toHaveBeenCalledWith(expect.objectContaining({ overrideAccess: true }));
  });

  it('caps the find limit at 100 and returns docs and totalDocs only', async () => {
    const { ctx, find } = makeCtx();

    const result = await findRecords({ collections: ['tasks'] }).execute(
      {
        collection: 'tasks',
        limit: 500,
        where: { title: { equals: 'A' } },
        sort: '-title',
        select: { title: true },
      },
      ctx,
    );

    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        limit: 100,
        where: { title: { equals: 'A' } },
        sort: '-title',
        select: { title: true },
      }),
    );
    expect(result).toEqual({ docs: [{ id: 1, title: 'A' }], totalDocs: 1, hasNextPage: false });
  });

  it('counts and totals with the run user, capping groups at 100', async () => {
    const { ctx, count, aggregate } = makeCtx();
    const where = { status: { equals: 'open' } };

    expect(
      await countRecords({ collections: ['tasks'] }).execute({ collection: 'tasks', where }, ctx),
    ).toEqual({ totalDocs: 7 });
    expect(count).toHaveBeenCalledWith({
      collection: 'tasks',
      where,
      req: ctx.req,
      overrideAccess: false,
    });

    const values = { tasks: { count: true as const }, value: { sum: 'amount' } };

    expect(
      await aggregateRecords({ collections: ['tasks'] }).execute(
        { collection: 'tasks', values, groupBy: { field: 'closedAt', by: 'month' }, limit: 500 },
        ctx,
      ),
    ).toEqual({
      groups: [{ group: { stage: 'won' }, values: { tasks: 2 } }],
      totalGroups: 1,
      hasNextPage: false,
    });
    expect(aggregate).toHaveBeenCalledWith({
      collection: 'tasks',
      values,
      groupBy: { field: 'closedAt', by: 'month' },
      limit: 100,
      page: 1,
      req: ctx.req,
      overrideAccess: false,
    });
  });

  it('sends no limit for one total over every match, which takes none', async () => {
    const { ctx, aggregate } = makeCtx();

    await aggregateRecords({ collections: ['tasks'] }).execute(
      { collection: 'tasks', values: { tasks: { count: true } }, limit: 5 },
      ctx,
    );

    expect(aggregate).toHaveBeenCalledWith({
      collection: 'tasks',
      values: { tasks: { count: true } },
      req: ctx.req,
      overrideAccess: false,
    });
  });

  it('refuses an aggregate with no values or an unknown total', () => {
    const { inputSchema } = aggregateRecords({ collections: ['tasks'] });

    expect(inputSchema.safeParse({ collection: 'tasks', values: {} }).success).toBe(false);
    expect(
      inputSchema.safeParse({ collection: 'tasks', values: { n: { median: 'amount' } } }).success,
    ).toBe(false);
  });

  it('updates and deletes one record by id or every match of a where', async () => {
    const { ctx, update, remove } = makeCtx();
    const where = { status: { equals: 'open' } };
    const updates = updateRecords({ collections: ['tasks'] });
    const deletes = deleteRecords({ collections: ['tasks'] });

    expect(
      await updates.execute({ collection: 'tasks', id: 1, data: { title: 'C' } }, ctx),
    ).toEqual({ docs: [{ id: 1, status: 'saved', changed: { title: 'C' } }], errors: [] });
    expect(
      await updates.execute({ collection: 'tasks', where, data: { title: 'C' } }, ctx),
    ).toEqual({
      docs: [{ id: 1, status: 'saved', changed: { title: 'C' } }],
      errors: [{ id: 3, message: 'Forbidden' }],
    });
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ where }));

    expect(await deletes.execute({ collection: 'tasks', id: 1 }, ctx)).toEqual({
      ids: [1],
      errors: [],
    });
    expect(await deletes.execute({ collection: 'tasks', where }, ctx)).toEqual({
      ids: [4, 5],
      errors: [],
    });
    expect(remove).toHaveBeenLastCalledWith(expect.objectContaining({ where }));
  });

  it.each([
    ['neither id nor where', {}],
    ['both id and where', { id: 1, where: { status: { equals: 'open' } } }],
    ['an empty where, which would match every record', { where: {} }],
    ['an empty and', { where: { and: [] } }],
    ['an empty or', { where: { or: [] } }],
    ['an or with an empty branch', { where: { or: [{ status: { equals: 'a' } }, {}] } }],
    ['an empty field condition', { where: { status: {} } }],
    ['an and of empty conditions', { where: { and: [{}, { status: {} }] } }],
    ['an in without a list', { where: { status: { in: null } } }],
    ['a not_in without a list', { where: { status: { not_in: null } } }],
  ])('refuses an update or delete with %s', (_, target) => {
    const options = { collections: ['tasks'] };

    expect(
      updateRecords(options).inputSchema.safeParse({ collection: 'tasks', data: {}, ...target })
        .success,
    ).toBe(false);
    expect(
      deleteRecords(options).inputSchema.safeParse({ collection: 'tasks', ...target }).success,
    ).toBe(false);
  });

  it('accepts a where with a real condition, however it nests', () => {
    const updates = updateRecords({ collections: ['tasks'] });

    for (const where of [
      { status: { equals: 'open' } },
      { and: [{}, { status: { equals: 'open' } }] },
      { or: [{ status: { equals: 'a' } }, { status: { equals: 'b' } }] },
      { status: { equals: 'open' }, or: [] },
    ]) {
      expect(updates.inputSchema.safeParse({ collection: 'tasks', where, data: {} }).success).toBe(
        true,
      );
    }
  });

  it("fails clearly on a listed collection the app doesn't have", async () => {
    const { ctx, find } = makeCtx();

    await expect(
      findRecords({ collections: ['ghosts'] }).execute({ collection: 'ghosts' }, ctx),
    ).rejects.toThrow("findRecords lists the collection 'ghosts', which this app doesn't have.");
    expect(find).not.toHaveBeenCalled();
  });

  it('asks a person before writes by default, never before reads', async () => {
    const { ctx } = makeCtx();
    const modes = await Promise.all(
      recordTools({ collections: ['tasks'] }).map((tool) => approvalOf(tool, ctx)),
    );

    expect(modes).toEqual([false, false, false, false, false, false, 'ask', 'ask', 'ask']);
  });

  it('takes the write approval from the approval option', async () => {
    const { ctx } = makeCtx();
    const off = recordTools({ collections: ['tasks'], approval: false });
    const ruled = recordTools({
      collections: ['tasks'],
      approval: ({ tool }) => (tool.slug === 'delete_records' ? 'required' : false),
    });

    expect(await Promise.all(off.map((tool) => approvalOf(tool, ctx)))).toEqual(
      Array.from({ length: 9 }, () => false),
    );
    expect(await Promise.all(ruled.map((tool) => approvalOf(tool, ctx)))).toEqual([
      ...Array.from({ length: 8 }, () => false),
      'required',
    ]);
  });

  it('lets one tool on its own ask, or not', async () => {
    const { ctx } = makeCtx();

    expect(await approvalOf(getRecord({ collections: ['tasks'], approval: 'ask' }), ctx)).toBe(
      'ask',
    );
    expect(await approvalOf(createRecord({ collections: ['tasks'], approval: false }), ctx)).toBe(
      false,
    );
  });

  it('lists saved records as sources, without opening them', async () => {
    const { ctx } = makeCtx();
    const creates = createRecord({ collections: ['tasks', 'clients'] });
    const updates = updateRecords({ collections: ['tasks'] });
    const created = { id: 2, title: 'Launch post' };

    expect(await creates.sources?.(created, ctx, { collection: 'tasks', data: {} })).toEqual([
      { collection: 'tasks', id: 2, title: 'Launch post' },
    ]);
    expect(await creates.sources?.(created, ctx, { collection: 'clients', data: {} })).toEqual([
      { collection: 'clients', id: 2 },
    ]);

    const input = { collection: 'tasks' as const, id: 1, data: { title: 'C' } };
    const saved = await updates.execute(input, ctx);

    expect(await updates.sources?.(saved, ctx, input)).toEqual([
      { collection: 'tasks', id: 1, title: 'C' },
    ]);
    expect(await updates.sources?.({ docs: [], errors: [] }, ctx, input)).toEqual([]);
  });

  it('is answered by the browser, and refuses shown for a record the person cannot read', async () => {
    const { ctx, findByID } = makeCtx();
    const opens = openRecord({ collections: ['tasks'] });
    const input = { collection: 'tasks', id: 1 };
    const shown = { collection: 'tasks', id: 1, status: 'shown' as const };
    const held = { ...shown, status: 'held' as const, reason: 'unsaved-changes' as const };
    const unreadable = { ...shown, status: 'unavailable' as const, reason: 'unreadable' as const };

    expect(opens).not.toHaveProperty('execute');
    expect(opens.client).not.toHaveProperty('resolve');
    expect(opens.client.kind).toBe('record-panel');
    expect(await opens.client.validate?.({ req: ctx.req, input, output: shown })).toBe(true);
    expect(findByID).toHaveBeenCalledWith({
      collection: 'tasks',
      id: 1,
      req: ctx.req,
      overrideAccess: false,
      depth: 0,
    });

    findByID.mockRejectedValue(new Error('Not Found'));

    expect(await opens.client.validate?.({ req: ctx.req, input, output: shown })).toContain(
      "You can't read tasks 1",
    );
    expect(await opens.client.validate?.({ req: ctx.req, input, output: held })).toBe(true);
    expect(await opens.client.validate?.({ req: ctx.req, input, output: unreadable })).toBe(true);
  });

  it.each([
    [{ status: 'shown' }, true],
    [{ status: 'held', reason: 'unsaved-changes', showing: 'Home' }, true],
    [{ status: 'unavailable', reason: 'not-live' }, true],
    [{ status: 'unavailable', reason: 'no-panel' }, true],
    [{ status: 'unavailable', reason: 'unreadable' }, true],
    [{ status: 'shown', reason: 'unsaved-changes' }, false],
    [{ status: 'held' }, false],
    [{ status: 'unavailable', reason: 'unsaved-changes' }, false],
    [{ status: 'shown', id: 2 }, false],
    [{ status: 'shown', collection: 'clients' }, false],
    [{ status: 'shown', id: '1' }, true],
  ])('takes the answer %o only when it fits the call: %s', async (answer, valid) => {
    const { ctx } = makeCtx();
    const opens = openRecord({ collections: ['tasks', 'clients'] });
    const input = { collection: 'tasks', id: 1 };
    const output = opens.outputSchema.parse({ collection: 'tasks', id: 1, ...answer });

    expect((await opens.client.validate?.({ req: ctx.req, input, output })) === true).toBe(valid);
  });

  it('refuses an answer it never offered and an approval option', () => {
    const opens = openRecord({ collections: ['tasks'] });

    expect(
      opens.outputSchema.safeParse({ collection: 'tasks', id: 1, status: 'opened' }).success,
    ).toBe(false);
    expect(
      opens.outputSchema.safeParse({ collection: 'tasks', id: 1, status: 'shown', title: 'X' })
        .success,
    ).toBe(false);
    expect(() =>
      openRecord({ collections: ['tasks'], approval: 'ask' } as Parameters<typeof openRecord>[0]),
    ).toThrow('[frogbot] openRecord: unknown option `approval`.');
    expect(() =>
      openRecord({ collections: ['tasks'], approval: undefined } as Parameters<
        typeof openRecord
      >[0]),
    ).not.toThrow();
  });

  it('lists the record it opened as a source, titled from a fresh read', async () => {
    const { ctx, findByID } = makeCtx();
    const opens = openRecord({ collections: ['tasks'] });
    const input = { collection: 'tasks', id: 1 } as const;

    expect(
      await opens.sources?.({ collection: 'tasks', id: 1, status: 'held' }, ctx, input),
    ).toEqual([{ collection: 'tasks', id: 1, title: 'A' }]);
    expect(
      await opens.sources?.(
        { collection: 'tasks', id: 1, status: 'unavailable', reason: 'unreadable' },
        ctx,
        input,
      ),
    ).toEqual([]);
    expect(findByID).toHaveBeenCalledWith({
      collection: 'tasks',
      id: 1,
      req: ctx.req,
      overrideAccess: false,
      depth: 0,
    });
  });

  it('says it opened only the records the browser showed', () => {
    const summary = openRecord({ collections: ['tasks'] }).summary as (args: {
      calls: { input: { collection: 'tasks'; id: number }; output?: { status: string } }[];
    }) => string;

    const call = (status: string) => ({
      input: { collection: 'tasks' as const, id: 1 },
      output: { status },
    });

    expect(summary({ calls: [call('shown')] })).toBe('opened tasks');
    expect(summary({ calls: [call('held')] })).toBe("couldn't open tasks");
    expect(summary({ calls: [call('shown'), call('unavailable')] })).toBe('opened 1 of 2 records');
  });

  it('lists no sources for a call skipped for client input', async () => {
    const { ctx } = makeCtx();
    const skipped = { skipped: true, reason: 'Not run' } as never;

    expect(
      await createRecord({ collections: ['tasks'] }).sources?.(skipped, ctx, {
        collection: 'tasks',
        data: {},
      }),
    ).toEqual([]);
    expect(
      await updateRecords({ collections: ['tasks'] }).sources?.(skipped, ctx, {
        collection: 'tasks',
        id: 1,
        data: {},
      }),
    ).toEqual([]);
  });

  it('marks server reads read-only and every server tool as inside the app', () => {
    const hints = recordTools({ collections: ['tasks'] }).map((tool) => {
      const annotations = 'annotations' in tool ? tool.annotations : undefined;

      return [annotations?.readOnlyHint, annotations?.openWorldHint];
    });

    expect(hints).toEqual([
      ...Array.from({ length: 3 }, () => [true, false]),
      [undefined, undefined],
      ...Array.from({ length: 2 }, () => [true, false]),
      ...Array.from({ length: 3 }, () => [false, false]),
    ]);
  });
});

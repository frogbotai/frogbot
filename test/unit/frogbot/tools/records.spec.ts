import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { resolveToolApproval } from '../../../../packages/frogbot/src/tools/approval.js';
import { sanitizeToolList } from '../../../../packages/frogbot/src/tools/config/sanitize.js';
import {
  createRecord,
  deleteRecords,
  findRecords,
  getRecord,
  recordTools,
  updateRecords,
} from '../../../../packages/frogbot/src/tools/records.js';
import type { ToolCtx } from '../../../../packages/frogbot/src/tools/types.js';

function makeCtx({ overrideAccess = false } = {}) {
  const find = vi.fn().mockResolvedValue({ docs: [{ id: 1, title: 'A' }], totalDocs: 1 });
  const findByID = vi.fn().mockResolvedValue({ id: 1, title: 'A' });
  const create = vi.fn().mockResolvedValue({ id: 2, title: 'B' });
  const update = vi.fn(({ id }: { id?: number }) =>
    Promise.resolve(
      id === undefined
        ? { docs: [{ id: 1, title: 'C' }], errors: [{ id: 3, message: 'Forbidden', extra: 1 }] }
        : { id: 1, title: 'C' },
    ),
  );

  const remove = vi.fn(({ id }: { id?: number }) =>
    Promise.resolve(id === undefined ? { docs: [{ id: 4 }, { id: 5 }], errors: [] } : { id: 1 }),
  );

  const frogbot = {
    collections: { tasks: { slug: 'tasks' }, clients: { slug: 'clients' } },
    find,
    findByID,
    create,
    update,
    delete: remove,
  };

  const ctx = {
    req: { frogbot },
    agent: { slug: 'assistant', runId: 'run-1' },
    overrideAccess,
  } as unknown as ToolCtx;

  return { ctx, find, findByID, create, update, remove };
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
  it('returns the five tools, which a tool list accepts', () => {
    const tools = recordTools({ collections: ['tasks'] });

    expect(tools.map(({ slug }) => slug)).toEqual([
      'find_records',
      'get_record',
      'create_record',
      'update_records',
      'delete_records',
    ]);
    expect(sanitizeToolList(tools, 'Agent').map(({ slug }) => slug)).toHaveLength(5);
  });

  it('makes each tool on its own, with the same slug as in the set', () => {
    const options = { collections: ['tasks'] };

    expect(
      [findRecords, getRecord, createRecord, updateRecords, deleteRecords].map(
        (make) => make(options).slug,
      ),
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
    const [find_, get_, create_, update_, delete_] = recordTools({ collections: ['tasks'] });

    await find_.execute({ collection: 'tasks' }, ctx);
    await get_.execute({ collection: 'tasks', id: 1 }, ctx);
    await create_.execute({ collection: 'tasks', data: { title: 'B' } }, ctx);
    await update_.execute({ collection: 'tasks', id: 1, data: { title: 'C' } }, ctx);
    await delete_.execute({ collection: 'tasks', id: 1 }, ctx);

    const access = { req: ctx.req, overrideAccess: false, depth: 0 };
    const one = { collection: 'tasks', id: 1, ...access };

    expect(find).toHaveBeenCalledWith({ collection: 'tasks', limit: 10, ...access });
    expect(findByID).toHaveBeenCalledWith(one);
    expect(create).toHaveBeenCalledWith({ collection: 'tasks', data: { title: 'B' }, ...access });
    expect(update).toHaveBeenCalledWith({ ...one, data: { title: 'C' } });
    expect(remove).toHaveBeenCalledWith(one);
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
    expect(result).toEqual({ docs: [{ id: 1, title: 'A' }], totalDocs: 1 });
  });

  it('updates and deletes one record by id or every match of a where', async () => {
    const { ctx, update, remove } = makeCtx();
    const where = { status: { equals: 'open' } };
    const updates = updateRecords({ collections: ['tasks'] });
    const deletes = deleteRecords({ collections: ['tasks'] });

    expect(
      await updates.execute({ collection: 'tasks', id: 1, data: { title: 'C' } }, ctx),
    ).toEqual({ docs: [{ id: 1, title: 'C' }], errors: [] });
    expect(
      await updates.execute({ collection: 'tasks', where, data: { title: 'C' } }, ctx),
    ).toEqual({ docs: [{ id: 1, title: 'C' }], errors: [{ id: 3, message: 'Forbidden' }] });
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

    expect(modes).toEqual([false, false, 'ask', 'ask', 'ask']);
  });

  it('takes the write approval from the approval option', async () => {
    const { ctx } = makeCtx();
    const off = recordTools({ collections: ['tasks'], approval: false });
    const ruled = recordTools({
      collections: ['tasks'],
      approval: ({ tool }) => (tool.slug === 'delete_records' ? 'required' : false),
    });

    expect(await Promise.all(off.map((tool) => approvalOf(tool, ctx)))).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(await Promise.all(ruled.map((tool) => approvalOf(tool, ctx)))).toEqual([
      false,
      false,
      false,
      false,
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

  it('marks reads read-only and every tool as inside the app', () => {
    const hints = recordTools({ collections: ['tasks'] }).map(({ annotations }) => [
      annotations?.readOnlyHint,
      annotations?.openWorldHint,
    ]);

    expect(hints).toEqual([
      [true, false],
      [true, false],
      [false, false],
      [false, false],
      [false, false],
    ]);
  });
});

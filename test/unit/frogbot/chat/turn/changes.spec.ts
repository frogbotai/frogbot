import type { UIMessage, UIMessageChunk } from 'ai';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { viewableParts } from '../../../../../packages/frogbot/src/chat/turn/changeAccess.js';
import {
  toolChangeData,
  toolChanges,
} from '../../../../../packages/frogbot/src/chat/turn/changes.js';
import type {
  AnyTool,
  Tool,
  ToolChange,
  ToolCtx,
} from '../../../../../packages/frogbot/src/tools/types.js';

const deals = {
  admin: { useAsTitle: 'title' },
  flattenedFields: [
    { name: 'title', type: 'text', label: 'Title' },
    { name: 'stage', type: 'text', label: 'Stage' },
    { name: 'internal', type: 'text', label: 'Internal', hidden: true },
    { name: 'updatedAt', type: 'date', label: 'Updated At' },
  ],
};

function makeCtx() {
  const error = vi.fn();

  return {
    ctx: {
      req: {
        frogbot: { logger: { error } },
        payload: { collections: { deals: { config: deals } } },
        i18n: { language: 'en', t: (key: string) => key },
        context: {},
      },
      agent: { slug: 'sales', runId: 'run-1' },
      overrideAccess: false,
    } as unknown as ToolCtx,
    error,
  };
}

const harbor: ToolChange = {
  collection: 'deals',
  id: 1,
  status: 'saved',
  before: { title: 'Harbor', stage: 'Qualified', internal: 'a', updatedAt: '2026-01-01' },
  after: { title: 'Harbor', stage: 'Proposal', internal: 'b', updatedAt: '2026-01-02' },
};

function tool(slug: string, changes?: Tool['changes']): AnyTool {
  return {
    slug,
    description: slug,
    inputSchema: z.object({}),
    execute: () => ({}),
    ...(changes ? { changes } : {}),
  };
}

function call(toolName: string, output: unknown = {}, preliminary?: true): UIMessageChunk[] {
  const toolCallId = `call-${toolName}`;

  return [
    { type: 'tool-input-available', toolCallId, toolName, input: { id: 1 } },
    { type: 'tool-output-available', toolCallId, output, ...(preliminary ? { preliminary } : {}) },
  ];
}

async function run(
  chunks: UIMessageChunk[],
  props: Parameters<typeof toolChanges>[0],
): Promise<UIMessageChunk[]> {
  const out: UIMessageChunk[] = [];
  const stream = new ReadableStream<UIMessageChunk>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);

      controller.close();
    },
  }).pipeThrough(toolChanges(props));

  for await (const chunk of stream) out.push(chunk);

  return out;
}

function changeParts(chunks: UIMessageChunk[]): unknown[] {
  return chunks.flatMap((chunk) =>
    chunk.type === 'data-record-change' && 'data' in chunk ? [chunk.data] : [],
  );
}

describe('toolChanges', () => {
  it("adds one part per record right after the call's result, with only the fields that differ", async () => {
    const { ctx } = makeCtx();
    const changes = vi.fn(() => [harbor]);
    const out = await run(call('update_deals', { ok: true }), {
      tools: [tool('update_deals', changes)],
      ctx,
    });

    expect(changes).toHaveBeenCalledWith({ ok: true }, ctx, { id: 1 });
    expect(out.map(({ type }) => type)).toEqual([
      'tool-input-available',
      'tool-output-available',
      'data-record-change',
    ]);
    expect(out[2]).toEqual({
      type: 'data-record-change',
      id: 'call-update_deals:deals:1',
      data: {
        toolCallId: 'call-update_deals',
        collection: 'deals',
        id: 1,
        title: 'Harbor',
        status: 'saved',
        fields: [{ path: 'stage', label: 'Stage', before: 'Qualified', after: 'Proposal' }],
      },
    });
  });

  it('adds nothing for a tool without changes, a preliminary result or a client tool', async () => {
    const { ctx } = makeCtx();
    const clientChanges = vi.fn(() => [harbor]);
    const client = {
      ...tool('ask'),
      execute: undefined,
      outputSchema: z.object({}),
      client: { kind: 'ask' },
      changes: clientChanges,
    } as unknown as AnyTool;

    const out = await run(
      [...call('read_deals'), ...call('update_deals', {}, true), ...call('ask')],
      { tools: [tool('read_deals'), tool('update_deals', () => [harbor]), client], ctx },
    );

    expect(changeParts(out)).toEqual([]);
    expect(clientChanges).not.toHaveBeenCalled();
  });

  it('logs a throwing changes and adds nothing, keeping the result', async () => {
    const { ctx, error } = makeCtx();
    const out = await run(call('update_deals'), {
      tools: [
        tool('update_deals', () => {
          throw new Error('boom');
        }),
      ],
      ctx,
    });

    expect(out.map(({ type }) => type)).toEqual(['tool-input-available', 'tool-output-available']);
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ tool: 'update_deals' }),
      expect.stringContaining('failed to list its changes'),
    );
  });

  it('marks a saved record with no differing field unchanged, and keeps a failed one', async () => {
    const { ctx } = makeCtx();
    const out = await run(call('update_deals'), {
      tools: [
        tool('update_deals', () => [
          { ...harbor, after: harbor.before },
          { collection: 'deals', id: 2, status: 'failed', message: 'Locked.' },
          { collection: 'nope', id: 3, status: 'saved' } as unknown as ToolChange,
          { id: 4 } as unknown as ToolChange,
        ]),
      ],
      ctx,
    });

    expect(changeParts(out)).toEqual([
      expect.objectContaining({ id: 1, status: 'unchanged', fields: [] }),
      expect.objectContaining({
        id: 2,
        title: '2',
        status: 'failed',
        message: 'Locked.',
        fields: [],
      }),
    ]);
  });

  it('adds the changes of a call approved since the reply paused, using its stored input', async () => {
    const { ctx } = makeCtx();
    const changes = vi.fn(() => [harbor]);
    const resumed = {
      id: 'reply',
      role: 'assistant',
      parts: [
        {
          type: 'tool-update_deals',
          toolCallId: 'call-paused',
          state: 'approval-responded',
          input: { id: 9 },
          approval: { id: 'a', approved: true },
        },
      ],
    } as unknown as UIMessage;

    const out = await run(
      [{ type: 'tool-output-available', toolCallId: 'call-paused', output: {} }],
      { tools: [tool('update_deals', changes)], ctx, resumed },
    );

    expect(changes).toHaveBeenCalledWith({}, ctx, { id: 9 });
    expect(changeParts(out)).toHaveLength(1);
  });
});

const people = {
  admin: { useAsTitle: 'name' },
  flattenedFields: [
    { name: 'name', type: 'text', label: 'Name', access: { read: () => false } },
    { name: 'stage', type: 'text', label: 'Stage' },
    {
      name: 'lines',
      type: 'array',
      label: 'Lines',
      flattenedFields: [
        { name: 'label', type: 'text', label: 'Label' },
        { name: 'cost', type: 'number', label: 'Cost', hidden: true },
      ],
    },
  ],
};

const peopleCtx = {
  req: {
    frogbot: { logger: { error: () => undefined } },
    payload: { collections: { people: { config: people } } },
    i18n: { language: 'en', t: (key: string) => key },
    context: {},
  },
  agent: { slug: 'sales', runId: 'run-1' },
  overrideAccess: false,
} as unknown as ToolCtx;

describe('a change as Payload hands it to afterChange', () => {
  const change: ToolChange = {
    collection: 'people',
    id: 1,
    status: 'saved',
    before: { name: 'Secret Person', stage: 'a', lines: [{ id: 'r1', label: 'x', cost: 5 }] },
    after: { stage: 'a', lines: [{ id: 'r1', label: 'x' }] },
  };

  it('does not title the record with a field the user may not read', async () => {
    const data = await toolChangeData({ ctx: peopleCtx, toolCallId: 'c', change });

    expect(data?.title).not.toBe('Secret Person');
  });

  it('does not report an array as changed when only a hidden sub-field differs', async () => {
    const data = await toolChangeData({ ctx: peopleCtx, toolCallId: 'c', change });

    expect(data?.status).toBe('unchanged');
    expect(data?.fields).toEqual([]);
  });
});

describe('a reopened change whose title field the viewer may not read', () => {
  it('shows the id in place of the stored title', async () => {
    const req = {
      payload: {
        collections: { people: { config: people } },
        find: () => Promise.resolve({ docs: [{ id: 1, stage: 'b' }] }),
      },
      context: {},
    } as unknown as Parameters<typeof viewableParts>[0];

    const [part] = await viewableParts(req, [
      {
        type: 'data-record-change',
        id: 'c',
        data: {
          toolCallId: 'c',
          collection: 'people',
          id: 1,
          title: 'Secret Person',
          status: 'saved',
          fields: [{ path: 'stage', label: 'Stage', before: 'a', after: 'b' }],
        },
      },
    ]);

    expect(part).toMatchObject({ data: { title: '1', fields: [{ path: 'stage', after: 'b' }] } });
  });
});

describe('an update_records call skipped for client input', () => {
  it('lists no changes and logs no error', async () => {
    const { updateRecords } =
      await import('../../../../../packages/frogbot/src/tools/records/write.js');

    const { SKIPPED_FOR_CLIENT_INPUT } =
      await import('../../../../../packages/frogbot/src/agents/tools.js');

    const update = updateRecords({ collections: ['deals'] }) as unknown as AnyTool;
    const { ctx, error } = makeCtx();
    const out = await run(
      [
        { type: 'tool-input-available', toolCallId: 'c2', toolName: 'update_records', input: {} },
        { type: 'tool-output-available', toolCallId: 'c2', output: SKIPPED_FOR_CLIENT_INPUT },
      ],
      { tools: [update], ctx },
    );

    expect(changeParts(out)).toEqual([]);
    expect(error).not.toHaveBeenCalled();
  });
});

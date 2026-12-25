import type { UIMessage, UIMessageChunk } from 'ai';
import { getToolName, isToolUIPart } from 'ai';

import { changedFields, fieldAtPath } from '../../changes/fields.js';
import { displayFields, type FieldRelations } from '../../changes/format.js';
import { toPayloadRequest } from '../../seams/request.js';
import type { AnyTool, ToolChange, ToolCtx } from '../../tools/types.js';
import { isClientTool } from '../../tools/types.js';
import { isRecord } from '../../utilities/isRecord.js';

/** The message part that holds what one tool call did to one record. */
export const TOOL_CHANGE_PART = 'data-record-change';

/** One field of a changed record. A value is `null` when empty; with `denied`, neither is set. */
export type ToolChangeField = {
  path: string;
  label: string;
  before?: string | null;
  after?: string | null;
  /** The viewer may no longer read this field. */
  denied?: true;
  /** For a relationship or upload field, the records it pointed to. */
  relations?: FieldRelations;
};

/** What one tool call did to one record, as the chat stores and shows it. */
export type ToolChangeData = {
  toolCallId: string;
  collection: string;
  id: number | string;
  title: string;
  status: 'saved' | 'draft' | 'unchanged' | 'failed';
  message?: string;
  /** The viewer may no longer read this record. */
  unavailable?: true;
  fields: ToolChangeField[];
};

type ListChanges = (output: unknown, ctx: ToolCtx, input: unknown) => unknown;

function isToolChange(change: unknown): change is ToolChange {
  if (!isRecord(change)) return false;

  const { collection, id, status } = change;

  return (
    typeof collection === 'string' &&
    (typeof id === 'string' || typeof id === 'number') &&
    (status === 'saved' || status === 'draft' || status === 'failed')
  );
}

/**
 * Whether the collection's `useAsTitle` field is one the request's user may read in `doc`, so a
 * stored title may show. `false` for a hidden or unreadable field, and for a title that is the `id`.
 */
export async function titleReadable(
  args: Omit<Parameters<typeof fieldAtPath>[0], 'path'>,
): Promise<boolean> {
  const useAsTitle = args.collection.admin.useAsTitle;

  if (!useAsTitle || useAsTitle === 'id') return false;

  return (await fieldAtPath({ ...args, path: useAsTitle }))?.readable === true;
}

function titleOf(useAsTitle: string, ...docs: Record<string, unknown>[]): string | undefined {
  for (const doc of docs) {
    const title = doc[useAsTitle];

    if ((typeof title === 'string' && title) || typeof title === 'number') return String(title);
  }

  return undefined;
}

/**
 * A tool's change as the chat stores it: only the fields that differ, without hidden fields or
 * fields the run's user may not read, formatted by type. `undefined` for a collection the app
 * doesn't have.
 */
export async function toolChangeData({
  ctx,
  toolCallId,
  change,
}: {
  ctx: ToolCtx;
  toolCallId: string;
  change: ToolChange;
}): Promise<ToolChangeData | undefined> {
  const req = toPayloadRequest(ctx.req);
  const collection = req.payload.collections[change.collection]?.config;

  if (!collection) return undefined;

  const base = { toolCallId, collection: change.collection, id: change.id };
  const before = isRecord(change.before) ? change.before : {};
  const after = isRecord(change.after) ? change.after : {};
  const access = { req, collection, overrideAccess: ctx.overrideAccess, id: change.id, doc: after };
  const title =
    ((await titleReadable(access)) &&
      titleOf(collection.admin.useAsTitle ?? 'id', after, before)) ||
    String(change.id);

  if (change.status === 'failed') {
    return {
      ...base,
      title,
      status: 'failed',
      ...(typeof change.message === 'string' && change.message ? { message: change.message } : {}),
      fields: [],
    };
  }

  const changed = await changedFields({
    req,
    collection,
    overrideAccess: ctx.overrideAccess,
    id: change.id,
    doc: after,
    before,
    after,
  });

  return {
    ...base,
    title,
    status: changed.length ? change.status : 'unchanged',
    fields: await displayFields({ req, overrideAccess: ctx.overrideAccess, changed }),
  };
}

type Call = { toolName: string; input: unknown };

/**
 * Passes every chunk through and, after a server tool's final result, adds one
 * `data-record-change` part per record its `changes` returns, right after the result. On a resumed
 * reply, calls already on the message keep their input, so a call approved since it paused adds
 * its changes when it runs. Failed calls add none.
 */
export function toolChanges({
  tools,
  ctx,
  resumed,
}: {
  tools: readonly AnyTool[];
  ctx: ToolCtx;
  resumed?: UIMessage;
}): TransformStream<UIMessageChunk, UIMessageChunk> {
  const withChanges = new Map<string, ListChanges>(
    tools.flatMap((tool) =>
      !isClientTool(tool) && tool.changes
        ? [[tool.slug, tool.changes as ListChanges] as const]
        : [],
    ),
  );

  const calls = new Map<string, Call>(
    (resumed?.parts ?? [])
      .filter(isToolUIPart)
      .map((part) => [part.toolCallId, { toolName: getToolName(part), input: part.input }]),
  );

  const list = async (call: Call, output: unknown): Promise<ToolChange[]> => {
    try {
      const listed = await withChanges.get(call.toolName)?.(output, ctx, call.input);

      return Array.isArray(listed) ? listed.filter(isToolChange) : [];
    } catch (error) {
      ctx.req.frogbot.logger.error(
        { error, tool: call.toolName },
        `[frogbot] Tool \`${call.toolName}\` failed to list its changes.`,
      );

      return [];
    }
  };

  const enqueueChanges = async (
    toolCallId: string,
    output: unknown,
    controller: TransformStreamDefaultController<UIMessageChunk>,
  ) => {
    const call = calls.get(toolCallId);

    if (!call || !withChanges.has(call.toolName)) return;

    for (const change of await list(call, output)) {
      let data: ToolChangeData | undefined;

      try {
        data = await toolChangeData({ ctx, toolCallId, change });
      } catch (error) {
        ctx.req.frogbot.logger.error(
          { error, tool: call.toolName },
          `[frogbot] Tool \`${call.toolName}\` listed a change FrogBot couldn't show.`,
        );
      }

      if (!data) continue;

      controller.enqueue({
        type: TOOL_CHANGE_PART,
        id: `${toolCallId}:${change.collection}:${change.id}`,
        data,
      });
    }
  };

  return new TransformStream({
    async transform(chunk, controller) {
      controller.enqueue(chunk);

      if (chunk.type === 'tool-input-available') {
        calls.set(chunk.toolCallId, { toolName: chunk.toolName, input: chunk.input });

        return;
      }

      if (chunk.type === 'tool-output-available' && chunk.preliminary !== true) {
        await enqueueChanges(chunk.toolCallId, chunk.output, controller);
      }
    },
  });
}

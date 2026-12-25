import type { TextStreamPart, ToolSet, UIMessage } from 'ai';
import { getToolName, isToolUIPart } from 'ai';

import type { AnyTool, ToolCtx, ToolSource } from '../../tools/types.js';
import { isClientTool } from '../../tools/types.js';

export type ToolSourcesProps = {
  tools: readonly AnyTool[];
  ctx: ToolCtx;
  /** The reply this turn resumes, whose answered client calls add their sources first. */
  resumed?: UIMessage;
};

type ListSources = (output: unknown, ctx: ToolCtx, input: unknown) => unknown;

export function sourceId({ collection, id }: Pick<ToolSource, 'collection' | 'id'>): string {
  return `${collection}:${id}`;
}

export function isToolSource(source: unknown): source is ToolSource {
  const { collection, id } = (source ?? {}) as Partial<Record<keyof ToolSource, unknown>>;

  return typeof collection === 'string' && (typeof id === 'string' || typeof id === 'number');
}

/** The ids of the tool sources already on a message. */
export function messageSourceIds(message: UIMessage | undefined): string[] {
  return (message?.parts ?? []).flatMap((part) =>
    part.type === 'source-document' && part.providerMetadata?.frogbot ? [part.sourceId] : [],
  );
}

/**
 * Passes every part through and, after a server tool's final result, adds one `source` part per
 * record its `sources` returns that the message doesn't have yet. On a resumed reply, the client
 * calls answered since it paused add theirs first, right after `start`. Failed calls add none.
 */
export function toolSources<TOOLS extends ToolSet>({
  tools,
  ctx,
  resumed,
}: ToolSourcesProps): TransformStream<TextStreamPart<TOOLS>, TextStreamPart<TOOLS>> {
  const withSources = new Map<string, { client: boolean; list: ListSources }>(
    tools.flatMap((tool) =>
      tool.sources
        ? [[tool.slug, { client: isClientTool(tool), list: tool.sources as ListSources }] as const]
        : [],
    ),
  );

  const written = new Set(messageSourceIds(resumed));

  const answered = (resumed?.parts ?? []).filter(isToolUIPart).flatMap((part) => {
    const tool = withSources.get(getToolName(part));

    return tool?.client && part.state === 'output-available'
      ? [{ toolName: getToolName(part), input: part.input, output: part.output }]
      : [];
  });

  const read = async ({
    input,
    output,
    toolName,
  }: {
    input: unknown;
    output: unknown;
    toolName: string;
  }): Promise<ToolSource[]> => {
    try {
      const listed = await withSources.get(toolName)?.list(output, ctx, input);

      return Array.isArray(listed) ? listed.filter(isToolSource) : [];
    } catch (error) {
      ctx.req.frogbot.logger.error(
        { error, tool: toolName },
        `[frogbot] Tool \`${toolName}\` failed to list its sources.`,
      );

      return [];
    }
  };

  const enqueueSources = async (
    call: { input: unknown; output: unknown; toolName: string },
    controller: TransformStreamDefaultController<TextStreamPart<TOOLS>>,
  ) => {
    for (const source of await read(call)) {
      const id = sourceId(source);

      if (written.has(id)) continue;

      written.add(id);

      controller.enqueue({
        type: 'source',
        sourceType: 'document',
        id,
        mediaType: 'application/json',
        title: source.title || String(source.id),
        providerMetadata: { frogbot: { collection: source.collection, id: source.id } },
      });
    }
  };

  return new TransformStream({
    async transform(part, controller) {
      controller.enqueue(part);

      if (part.type === 'start') {
        for (const call of answered.splice(0)) await enqueueSources(call, controller);

        return;
      }

      if (part.type !== 'tool-result' || part.preliminary === true) return;

      if (withSources.get(part.toolName)?.client === false) await enqueueSources(part, controller);
    },
  });
}

import type { ModelMessage } from 'ai';

import type { DocID } from '../collections/config/types.js';
import type { AnyTool } from '../tools/types.js';
import { type MemoryResolvedScope, memoryRun, type MemoryRunSource } from './run-context.js';
import { MEMORY_TOOL_SLUGS, memoryTools } from './tools.js';
import type { MemoryAdapter, MemoryCompactionTurn } from './types.js';

/** Checks an agent's `memory` option and returns its tools with the memory tools appended. */
export function withMemoryTools({
  memory,
  root,
  slug,
  tools,
}: {
  memory: unknown;
  root: MemoryAdapter | undefined;
  slug: string;
  tools: AnyTool[] | undefined;
}): AnyTool[] | undefined {
  if (memory === undefined || memory === false) return tools;

  if (memory !== true) {
    throw new Error(`[frogbot] Agent '${slug}' memory must be true or false.`);
  }

  if (!root) {
    throw new Error(
      `[frogbot] Agent '${slug}' sets \`memory: true\`, but memory is not configured. Set \`memory: databaseMemory()\` in your FrogBot config.`,
    );
  }

  for (const tool of tools ?? []) {
    if ((MEMORY_TOOL_SLUGS as readonly string[]).includes(tool.slug)) {
      throw new Error(`[frogbot] Tool slug '${tool.slug}' is reserved for agent memory.`);
    }
  }

  return [...(tools ?? []), ...memoryTools];
}

/** The messages about to be summarized, and their turns with authors, read only when the adapter has `beforeCompaction`. */
export type CompactionInput = {
  chatId: DocID;
  abortSignal?: AbortSignal;
  messages: ModelMessage[];
  turns: () => Promise<MemoryCompactionTurn[]>;
};

function startHook(
  source: MemoryRunSource,
  name: 'afterTurn' | 'beforeCompaction',
  call: (adapter: MemoryAdapter, scopes: MemoryResolvedScope[]) => Promise<void> | void,
) {
  const adapter = source.req.frogbot.config.memory;

  if (!adapter?.[name]) return;

  void (async () => {
    const memory = await memoryRun(source);

    await call(adapter, await memory.resolved());
  })().catch((error: unknown) => {
    source.req.frogbot.logger.error({ err: error }, `[frogbot] Memory ${name} failed.`);
  });
}

/** Starts the adapter's `afterTurn` without waiting for it. A throw is logged, never surfaced. */
export function startAfterTurn(source: MemoryRunSource, messages: readonly ModelMessage[]): void {
  startHook(source, 'afterTurn', (adapter, scopes) =>
    adapter.afterTurn?.({ req: source.req, namespace: adapter.namespace ?? '', scopes, messages }),
  );
}

/** Starts the adapter's `beforeCompaction` with the messages about to be summarized, without waiting for it. */
export function startBeforeCompaction(source: MemoryRunSource, input: CompactionInput): void {
  startHook(source, 'beforeCompaction', async (adapter, scopes) =>
    adapter.beforeCompaction?.({
      req: source.req,
      namespace: adapter.namespace ?? '',
      scopes,
      chatId: input.chatId,
      ...(input.abortSignal ? { abortSignal: input.abortSignal } : {}),
      messages: input.messages,
      turns: await input.turns(),
    }),
  );
}

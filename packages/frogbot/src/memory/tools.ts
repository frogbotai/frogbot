import { z } from 'zod';

import type { ToolApproval, ToolApprovalOption, ToolApprovalResult } from '../tools/approval.js';
import type { AnyTool, ToolCtx, ToolSummaryCall } from '../tools/types.js';
import { memoryLine, stripHidden } from './line.js';
import { type MemoryRun, memoryRun } from './run-context.js';
import type { Memory, MemoryCallArgs } from './types.js';

export const MEMORY_TOOL_SLUGS = [
  'memory_search',
  'memory_save',
  'memory_update',
  'memory_forget',
] as const;

export type MemoryToolSlug = (typeof MEMORY_TOOL_SLUGS)[number];

const DEFAULT_APPROVAL: Record<MemoryToolSlug, ToolApprovalOption> = {
  memory_search: false,
  memory_save: false,
  memory_update: false,
  memory_forget: 'ask',
};

const SEARCH_LIMIT = 10;

const FORBIDDEN = 'Memory forbidden: the app does not let this person change this scope.';

const READ_FORBIDDEN = 'Memory forbidden: the app does not let this person read this scope.';

const EMPTY = 'is empty once hidden characters are removed.';

const keyInput = z.string().min(1).max(200);

const scopeInput = z
  .string()
  .optional()
  .describe(
    'A scope word from the Memory section of your instructions, such as `me` or `agent`. Never an ID.',
  );

const lineScopeInput = z
  .string()
  .optional()
  .describe(
    'The scope shown in the memory line, such as `team` in `- [17] (team) …`. Defaults to `me` when someone is signed in, otherwise `agent`.',
  );

const lineIdInput = z.string().min(1).describe('The memory id, such as `17` in `- [17] (team) …`');

function approvalFor(slug: MemoryToolSlug): ToolApproval {
  return (args): ToolApprovalResult | Promise<ToolApprovalResult> => {
    const option =
      args.req.frogbot.config.memory?.tools?.[slug]?.approval ?? DEFAULT_APPROVAL[slug];

    return typeof option === 'function' ? option(args) : option;
  };
}

function line(memory: Memory): string {
  return memoryLine(memory, { pinned: memory.pinned });
}

function isBlank(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.trim() === '';
}

async function call<T>(
  ctx: ToolCtx,
  run: (args: { memory: MemoryRun; base: Omit<MemoryCallArgs, 'scope'> }) => Promise<T>,
): Promise<T> {
  const memory = await memoryRun(ctx);

  return run({ memory, base: memory.callArgs });
}

/**
 * The memory tools an agent with `memory: true` gets. List them in an MCP server plugin's tools to
 * serve memory over MCP. They take a scope word, never a scope ID, and run as the run's user.
 */
export const memoryTools: readonly AnyTool[] = [
  {
    slug: 'memory_search',
    label: { en: 'Memory: Search' },
    summary: ({ calls }: { calls: ToolSummaryCall<{ query: string }>[] }) =>
      calls.length === 1
        ? `searched memory for '${calls[0].input.query}'`
        : `searched memory ${calls.length} times`,
    description:
      'Search saved memories. Without a scope, searches every scope you can use. Results show each memory as `[id] (scope, key) text`.',
    inputSchema: z.object({
      query: z.string().min(1).describe('What to look for'),
      scope: scopeInput,
    }),
    approval: approvalFor('memory_search'),
    execute: ({ query, scope }, ctx) =>
      call(ctx, async ({ memory, base }) => {
        if (scope !== undefined && !(await memory.mayRead(scope))) return READ_FORBIDDEN;

        const scopes = scope === undefined ? await memory.available() : [scope];
        const hits = (
          await Promise.all(
            scopes.map((word) =>
              ctx.req.frogbot.memory.search({ ...base, scope: word, query, limit: SEARCH_LIMIT }),
            ),
          )
        )
          .flat()
          .sort((a, b) => b.score - a.score)
          .slice(0, SEARCH_LIMIT);

        return hits.length === 0
          ? 'No memories found.'
          : hits.map((hit) => line(hit.memory)).join('\n');
      }),
  },
  {
    slug: 'memory_save',
    label: { en: 'Memory: Save' },
    summary: ({ calls }) =>
      calls.length === 1 ? 'saved a memory' : `saved ${calls.length} memories`,
    description:
      'Save a fact worth remembering in later chats. Saving with an existing `key` replaces that memory. Pin only facts needed in every chat.',
    inputSchema: z.object({
      text: z.string().min(1).describe('The fact, in one or two sentences'),
      scope: scopeInput,
      key: keyInput.optional().describe('A stable name, such as `preferred-contact`'),
      pinned: z.boolean().optional().describe('Keep it in view in every chat'),
    }),
    approval: approvalFor('memory_save'),
    execute: ({ key, pinned, scope, text }, ctx) =>
      call(ctx, async ({ memory, base }) => {
        const target = scope ?? memory.defaultScope();
        const clean = { text: stripHidden(text), key: stripHidden(key) };

        if (isBlank(clean.text)) return `Memory not saved: the text ${EMPTY}`;

        if (isBlank(clean.key)) return `Memory not saved: the key ${EMPTY}`;

        if (!(await memory.mayWrite(target))) return FORBIDDEN;

        const saved = await ctx.req.frogbot.memory.save({
          ...base,
          scope: target,
          text: clean.text,
          ...(clean.key === undefined ? {} : { key: clean.key }),
          ...(pinned === undefined ? {} : { pinned }),
        });

        return `Saved ${line(saved).slice(2)}`;
      }),
  },
  {
    slug: 'memory_update',
    label: { en: 'Memory: Update' },
    summary: ({ calls }) =>
      calls.length === 1 ? 'updated a memory' : `updated ${calls.length} memories`,
    description:
      'Change the text, key or pinned state of one memory by its id and the scope from the same line, as shown in your instructions or by `memory_search`. Shorten or merge pinned memories this way when a scope is full. Set `pinned: false` to unpin, or `key: null` to clear the key.',
    inputSchema: z.object({
      id: lineIdInput,
      scope: lineScopeInput,
      text: z.string().min(1).optional().describe('The new text, in one or two sentences'),
      key: keyInput.nullable().optional().describe('A new stable name, or null to clear it'),
      pinned: z.boolean().optional().describe('Keep it in view in every chat'),
    }),
    approval: approvalFor('memory_update'),
    execute: ({ id, key, pinned, scope, text }, ctx) =>
      call(ctx, async ({ memory, base }) => {
        const target = scope ?? memory.defaultScope();
        const clean = { text: stripHidden(text), key: stripHidden(key) };

        if (text === undefined && key === undefined && pinned === undefined) {
          return 'Memory not updated: give `text`, `key` or `pinned` to change.';
        }

        if (isBlank(clean.text)) return `Memory not updated: the text ${EMPTY}`;

        if (isBlank(clean.key)) return `Memory not updated: the key ${EMPTY}`;

        if (!(await memory.mayRead(target))) return READ_FORBIDDEN;

        if (!(await memory.mayWrite(target))) return FORBIDDEN;

        const updated = await ctx.req.frogbot.memory.update({
          ...base,
          scope: target,
          id,
          ...(clean.text === undefined ? {} : { text: clean.text }),
          ...(clean.key === undefined ? {} : { key: clean.key }),
          ...(pinned === undefined ? {} : { pinned }),
        });

        return `Updated ${line(updated).slice(2)}`;
      }),
  },
  {
    slug: 'memory_forget',
    label: { en: 'Memory: Forget' },
    summary: ({ calls }) =>
      calls.length === 1 ? 'forgot a memory' : `forgot ${calls.length} memories`,
    description:
      'Forget one memory by its id, as shown in your instructions or by `memory_search`, with the scope from the same line.',
    inputSchema: z.object({
      id: lineIdInput,
      scope: lineScopeInput,
    }),
    approval: approvalFor('memory_forget'),
    execute: ({ id, scope }, ctx) =>
      call(ctx, async ({ memory, base }) => {
        const target = scope ?? memory.defaultScope();

        if (!(await memory.mayWrite(target))) return FORBIDDEN;

        await ctx.req.frogbot.memory.forget({ ...base, scope: target, id });

        return `Forgot memory ${id}.`;
      }),
  },
];

import { getTranslation, type I18nClient } from '@payloadcms/translations';
import type { UIMessageChunk } from 'ai';

import type { AnyTool } from '../../tools/types.js';
import { isClientTool } from '../../tools/types.js';
import type { FrogBotRequest } from '../../types/request.js';

/** The fields of a message part that decide its run. */
export type RunPart = {
  type: string;
  id?: string;
  text?: string;
  toolCallId?: string;
  toolName?: string;
  state?: string;
  input?: unknown;
  output?: unknown;
  approval?: { isAutomatic?: boolean };
};

type RunToolPart = RunPart & { toolCallId: string };

/** Adjacent tool and thinking parts with no text between them: one folded line in the chat. */
export type PartRun = {
  /** The index of the run's first part in the message. */
  start: number;
  calls: RunToolPart[];
};

/** A run's summary, keyed by `runKey`. Sent while streaming as a transient `data-summary` part. */
export type RunSummary = { key: string; text: string };

const SKIPPED = new Set([
  'step-start',
  'source-url',
  'source-document',
  'data-mention',
  'data-record-change',
  'custom',
]);

const MAX_GROUPS = 3;

const MAX_LENGTH = 200;

const OWN_ROW_STATES = new Set(['output-error', 'output-denied']);

export function partToolName(part: RunPart): string | undefined {
  if (part.type === 'dynamic-tool') return part.toolName;

  return part.type.startsWith('tool-') ? part.type.slice(5) : undefined;
}

/**
 * Whether a part neither joins nor ends a run: step starts, sources, mentions, provider custom
 * parts, and text or finished thinking with nothing but whitespace.
 */
export function isSkippedPart(part: RunPart): boolean {
  const blank = typeof part.text !== 'string' || !part.text.trim();

  return (
    SKIPPED.has(part.type) ||
    (part.type === 'text' && blank) ||
    (part.type === 'reasoning' && part.state !== 'streaming' && blank)
  );
}

function isToolPart(part: RunPart): part is RunToolPart {
  return typeof part.toolCallId === 'string' && partToolName(part) !== undefined;
}

/** Whether a tool call renders as its own row whatever the tool: failed, denied or awaiting approval. */
export function hasOwnRow(part: RunPart): boolean {
  return (
    OWN_ROW_STATES.has(part.state ?? '') ||
    (part.state === 'approval-requested' && part.approval?.isAutomatic !== true)
  );
}

/**
 * Splits a message's parts into runs of adjacent tool and reasoning parts. Text, files and data
 * parts end a run, and so does a tool call for which `ownRow` is true; skipped parts
 * (`isSkippedPart`) are passed over.
 */
export function partRuns({
  parts,
  ownRow,
}: {
  parts: readonly RunPart[];
  ownRow: (part: RunToolPart) => boolean;
}): PartRun[] {
  const runs: PartRun[] = [];
  let current: PartRun | undefined;

  parts.forEach((part, index) => {
    if (isSkippedPart(part)) return;

    const tool = isToolPart(part) ? part : undefined;

    if (part.type !== 'reasoning' && (!tool || ownRow(tool))) {
      current = undefined;

      return;
    }

    if (!current) {
      current = { start: index, calls: [] };
      runs.push(current);
    }

    if (tool) current.calls.push(tool);
  });

  return runs;
}

/** The key a run's summary is sent under: its first call's id and its number of calls. */
export function runKey(calls: readonly { toolCallId: string }[]): string | undefined {
  return calls.length > 0 ? `${calls[0].toolCallId}+${calls.length}` : undefined;
}

type SummarizeProps = {
  tools: ReadonlyMap<string, AnyTool>;
  i18n: I18nClient;
  logger: FrogBotRequest['frogbot']['logger'];
};

function toolWords({
  name,
  pile,
  tools,
  i18n,
  logger,
}: SummarizeProps & { name: string; pile: RunToolPart[] }): string {
  const tool = tools.get(name);
  const summary = tool?.summary;
  const finished = pile.filter(({ state }) => state === 'output-available');

  if (summary !== undefined && finished.length > 0) {
    try {
      const words =
        typeof summary === 'function'
          ? summary({
              calls: finished.map(({ input, output }) => ({ input, output })),
              i18n,
              t: i18n.t,
            })
          : getTranslation(summary, i18n);

      if (typeof words === 'string' && words.trim()) return words.trim();
    } catch (error) {
      logger.warn({ error, tool: name }, `[frogbot] Tool \`${name}\` failed to summarize.`);
    }
  }

  const title = tool && !isClientTool(tool) ? tool.annotations?.title : undefined;
  const label = tool?.label ? getTranslation(tool.label, i18n) : (title ?? name);

  const count = distinctCalls(pile);

  return count > 1 ? `used ${midSentence(label)} ×${count}` : `used ${midSentence(label)}`;
}

function midSentence(label: string): string {
  return /^\p{Lu}\p{Ll}*(?:\s|$)/u.test(label) ? lowerFirst(label) : label;
}

function distinctCalls(pile: readonly RunToolPart[]): number {
  return new Set(pile.map(({ input }) => JSON.stringify(input ?? null))).size;
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function clip(text: string): string {
  if (text.length <= MAX_LENGTH) return text;

  const cut = text.slice(0, MAX_LENGTH);
  const last = cut.charCodeAt(cut.length - 1);

  return `${last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut}…`;
}

/**
 * A run's line: its calls piled by tool, each pile in its tool's words (`used <label>` and a count
 * without a `summary`, each cut at 200 characters), in the order each tool first ran. Past three
 * tools the rest read "and N more steps". The first letter is
 * capitalized and every later pile starts lowercase.
 */
export function summarizeRun({
  calls,
  ...props
}: SummarizeProps & { calls: readonly RunToolPart[] }): string {
  const piles = new Map<string, RunToolPart[]>();

  for (const call of calls) {
    const name = partToolName(call)!;

    piles.set(name, [...(piles.get(name) ?? []), call]);
  }

  const groups = [...piles];

  const shown = groups.slice(0, MAX_GROUPS).map(([name, pile], index) => {
    const words = clip(toolWords({ ...props, name, pile }));

    return index === 0 ? words : lowerFirst(words);
  });

  const more = groups.slice(MAX_GROUPS).reduce((total, [, pile]) => total + distinctCalls(pile), 0);
  const text = `${shown.join(', ')}${more ? `, and ${more} more ${more === 1 ? 'step' : 'steps'}` : ''}`;

  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Whether a tool's card stays out of folded lines: a tool that changes an artifact always does, any
 * other one when it has a card and `ownRow` (client tools and side panel views by default).
 */
export function keepsOwnRow(tool: AnyTool): boolean {
  if (!isClientTool(tool) && tool.artifact) return true;

  return (
    tool.component !== undefined &&
    (tool.ownRow ?? (isClientTool(tool) || ('panel' in tool && tool.panel !== undefined)))
  );
}

function hasCard(tool: AnyTool | undefined, part: RunToolPart): boolean {
  return !!tool && (keepsOwnRow(tool) || (isClientTool(tool) && part.state === 'input-available'));
}

function savedTodos(part: RunToolPart): unknown[] | undefined {
  if (part.state !== 'output-available') return undefined;

  const name = partToolName(part);
  const list =
    name === 'write_todos'
      ? (part.input as { todos?: unknown } | undefined)?.todos
      : name === 'read_todos'
        ? part.output
        : undefined;

  return Array.isArray(list) ? list : undefined;
}

const finished = (list: readonly unknown[] | undefined) =>
  !!list?.length && list.every((todo) => (todo as { status?: unknown })?.status === 'completed');

/**
 * The `write_todos` calls that start a Task List card, which ends a run: a message's first write
 * that didn't fail, and each later one that replaces a finished list. The chat UI's `todoCards`
 * applies the same rule, so both sides key runs alike.
 */
export function todoCardIds(parts: readonly RunPart[]): Set<string> {
  const ids = new Set<string>();
  let latest: unknown[] | undefined;

  for (const part of parts) {
    if (!isToolPart(part)) continue;

    if (
      partToolName(part) === 'write_todos' &&
      !OWN_ROW_STATES.has(part.state ?? '') &&
      (ids.size === 0 || finished(latest))
    ) {
      ids.add(part.toolCallId);
      latest = undefined;
    }

    latest = savedTodos(part) ?? latest;
  }

  return ids;
}

/** The summaries of a message's runs that have tool calls, by `runKey`. */
export function summarizeRuns({
  parts,
  ...props
}: SummarizeProps & { parts: readonly RunPart[] }): Record<string, string> {
  const cards = todoCardIds(parts);
  const ownRow = (part: RunToolPart) =>
    hasOwnRow(part) ||
    cards.has(part.toolCallId) ||
    hasCard(props.tools.get(partToolName(part)!), part);

  return Object.fromEntries(
    partRuns({ parts, ownRow }).flatMap(({ calls }) => {
      const key = runKey(calls);

      return key ? [[key, summarizeRun({ ...props, calls })]] : [];
    }),
  );
}

const registries = new WeakMap<object, Map<string, AnyTool>>();

/** An agent's tools by slug, or, with no agent, every agent's tools, the first agent's on a clash. */
export function summaryTools(req: FrogBotRequest, agent?: string): ReadonlyMap<string, AnyTool> {
  const own = agent ? req.frogbot.agents[agent] : undefined;

  if (own) return new Map((own.config.tools ?? []).map((tool) => [tool.slug, tool] as const));

  const cached = registries.get(req.frogbot.agents);

  if (cached) return cached;

  const tools = new Map<string, AnyTool>();

  for (const agent of Object.values(req.frogbot.agents)) {
    for (const tool of agent.config.tools ?? []) {
      if (!tools.has(tool.slug)) tools.set(tool.slug, tool);
    }
  }

  registries.set(req.frogbot.agents, tools);

  return tools;
}

function lastPart(
  parts: readonly RunPart[],
  match: (part: RunPart) => boolean,
): RunPart | undefined {
  for (let index = parts.length - 1; index >= 0; index--) {
    if (match(parts[index])) return parts[index];
  }

  return undefined;
}

function textPart(parts: readonly RunPart[], id: string): RunPart | undefined {
  return lastPart(parts, (part) => part.type === 'text' && part.id === id);
}

function applyChunk(parts: RunPart[], chunk: UIMessageChunk): void {
  const find = (toolCallId: string) => parts.find((part) => part.toolCallId === toolCallId);

  switch (chunk.type) {
    case 'text-start':
      parts.push({ type: 'text', id: chunk.id, text: '' });

      return;
    case 'text-delta': {
      const part = textPart(parts, chunk.id);

      if (part) part.text = `${part.text ?? ''}${chunk.delta}`;

      return;
    }

    case 'reasoning-start':
      parts.push({ type: 'reasoning', state: 'streaming' });

      return;
    case 'reasoning-end': {
      const part = lastPart(parts, ({ type }) => type === 'reasoning');

      if (part) part.state = 'done';

      return;
    }

    case 'file':
      parts.push({ type: 'file' });

      return;
    case 'tool-input-start':
    case 'tool-input-available': {
      const part = find(chunk.toolCallId);
      const arrived = chunk.type === 'tool-input-available';
      const state = arrived ? 'input-available' : 'input-streaming';
      const input = arrived ? chunk.input : undefined;

      if (part) {
        Object.assign(part, { state, input });

        return;
      }

      parts.push({
        type: chunk.dynamic ? 'dynamic-tool' : `tool-${chunk.toolName}`,
        toolName: chunk.toolName,
        toolCallId: chunk.toolCallId,
        state,
        input,
      });

      return;
    }

    case 'tool-input-error':
    case 'tool-output-error':
    case 'tool-output-denied': {
      const part = find(chunk.toolCallId);

      if (part) part.state = chunk.type === 'tool-output-denied' ? 'output-denied' : 'output-error';

      return;
    }

    case 'tool-output-available': {
      const part = find(chunk.toolCallId);

      if (part && chunk.preliminary !== true) {
        part.state = 'output-available';
        part.output = chunk.output;
      }

      return;
    }

    case 'tool-approval-request': {
      const part = find(chunk.toolCallId);

      if (part) {
        part.state = 'approval-requested';
        part.approval = { isAutomatic: chunk.isAutomatic };
      }

      return;
    }

    default:
      if (chunk.type.startsWith('data-') && !(chunk as { transient?: boolean }).transient) {
        parts.push({ type: chunk.type });
      }
  }
}

/**
 * Passes every chunk through and, after each call ends, when an answer's first words arrive and
 * when the turn finishes, adds a transient
 * `data-summary` part for each run whose summary the client doesn't have yet. Summaries are never
 * stored: a loaded message gets them from the messages collection's `summaries` field.
 */
export function runSummaries({
  req,
  tools,
  parts: seed = [],
}: {
  req: FrogBotRequest;
  tools: readonly AnyTool[];
  /** The parts of the message the turn continues, such as after an approval. */
  parts?: readonly RunPart[];
}): TransformStream<UIMessageChunk, UIMessageChunk> {
  const parts: RunPart[] = seed.map((part) => ({ ...part }));
  const byName = new Map(tools.map((tool) => [tool.slug, tool] as const));

  const sent = new Map<string, string>();
  let stepStart = parts.length;

  const emit = (controller: TransformStreamDefaultController<UIMessageChunk>) => {
    const summaries = summarizeRuns({
      parts,
      tools: byName,
      i18n: req.i18n,
      logger: req.frogbot.logger,
    });

    for (const [key, text] of Object.entries(summaries)) {
      if (sent.get(key) === text) continue;

      sent.set(key, text);

      controller.enqueue({
        type: 'data-summary',
        data: { key, text } satisfies RunSummary,
        transient: true,
      });
    }
  };

  return new TransformStream({
    transform(chunk, controller) {
      const opensAnswer =
        chunk.type === 'text-delta' &&
        chunk.delta.trim() !== '' &&
        !textPart(parts, chunk.id)?.text?.trim();

      if (opensAnswer || chunk.type === 'finish') emit(controller);

      if (chunk.type === 'start-step') stepStart = parts.length;

      if (chunk.type === 'reset-step') parts.length = stepStart;

      applyChunk(parts, chunk);

      const callEnded =
        (chunk.type === 'tool-output-available' && chunk.preliminary !== true) ||
        chunk.type === 'tool-output-error' ||
        chunk.type === 'tool-output-denied';

      if (callEnded) emit(controller);

      controller.enqueue(chunk);
    },
    flush: emit,
  });
}

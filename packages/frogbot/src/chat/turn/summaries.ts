import { getTranslation, type I18nClient } from '@payloadcms/translations';
import type { UIMessageChunk } from 'ai';

import type { AnyTool } from '../../tools/types.js';
import { isClientTool } from '../../tools/types.js';
import type { FrogBotRequest } from '../../types/request.js';

/** The fields of a message part that decide its run. */
export type RunPart = {
  type: string;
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

const SKIPPED = new Set(['step-start', 'source-url', 'source-document']);

const OWN_ROW_STATES = new Set(['output-error', 'output-denied']);

export function partToolName(part: RunPart): string | undefined {
  if (part.type === 'dynamic-tool') return part.toolName;

  return part.type.startsWith('tool-') ? part.type.slice(5) : undefined;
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
 * parts end a run, and so does a tool call for which `ownRow` is true; step starts and sources
 * are skipped.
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
    if (SKIPPED.has(part.type)) return;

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
  const arrived = pile.filter(({ state }) => state !== 'input-streaming');

  if (summary !== undefined && arrived.length > 0) {
    try {
      const words =
        typeof summary === 'function'
          ? summary({
              calls: arrived.map(({ input, output, state }) =>
                state === 'output-available' ? { input, output } : { input },
              ),
              i18n,
              t: i18n.t,
            })
          : getTranslation(summary, i18n);

      if (typeof words === 'string' && words.trim()) return words.trim();
    } catch (error) {
      logger.error({ error, tool: name }, `[frogbot] Tool \`${name}\` failed to summarize.`);
    }
  }

  const title = tool && !isClientTool(tool) ? tool.annotations?.title : undefined;
  const label = tool?.label ? getTranslation(tool.label, i18n) : (title ?? name);

  return pile.length > 1 ? `${label} ×${pile.length}` : label;
}

/**
 * A run's line: its calls piled by tool, each pile in its tool's words (label and count without a
 * `summary`), joined with commas in the order the tools first appear, first letter capitalized.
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

  const text = [...piles].map(([name, pile]) => toolWords({ ...props, name, pile })).join(', ');

  return text.charAt(0).toUpperCase() + text.slice(1);
}

function hasCard(tool: AnyTool | undefined, part: RunToolPart): boolean {
  return (
    !!tool &&
    (tool.component !== undefined || (isClientTool(tool) && part.state === 'input-available'))
  );
}

/** The summaries of a message's runs that have tool calls, by `runKey`. */
export function summarizeRuns({
  parts,
  ...props
}: SummarizeProps & { parts: readonly RunPart[] }): Record<string, string> {
  const ownRow = (part: RunToolPart) =>
    hasOwnRow(part) || hasCard(props.tools.get(partToolName(part)!), part);

  return Object.fromEntries(
    partRuns({ parts, ownRow }).flatMap(({ calls }) => {
      const key = runKey(calls);

      return key ? [[key, summarizeRun({ ...props, calls })]] : [];
    }),
  );
}

const registries = new WeakMap<object, Map<string, AnyTool>>();

/** Every agent's tools by slug, the first agent's on a clash. */
export function summaryTools(req: FrogBotRequest): ReadonlyMap<string, AnyTool> {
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

function applyChunk(parts: RunPart[], chunk: UIMessageChunk): void {
  const find = (toolCallId: string) => parts.find((part) => part.toolCallId === toolCallId);

  switch (chunk.type) {
    case 'text-start':
    case 'reasoning-start':
      parts.push({ type: chunk.type === 'text-start' ? 'text' : 'reasoning' });

      return;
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
 * Passes every chunk through and, when text starts and when the turn finishes, adds a transient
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
      if (chunk.type === 'text-start' || chunk.type === 'finish') emit(controller);

      if (chunk.type === 'start-step') stepStart = parts.length;

      if (chunk.type === 'reset-step') parts.length = stepStart;

      applyChunk(parts, chunk);
      controller.enqueue(chunk);
    },
    flush: emit,
  });
}

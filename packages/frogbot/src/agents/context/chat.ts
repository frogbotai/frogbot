import type { ModelMessage, UIMessage } from 'ai';
import { generateId, getToolName, isToolUIPart } from 'ai';

import { compactedHistory, compactionEpoch } from '../../chat/compaction/history.js';
import type { DocID } from '../../collections/config/types.js';
import { memoryLine } from '../../memory/line.js';
import type { MemoryResolvedScope } from '../../memory/run-context.js';
import type { Memory } from '../../memory/types.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { BuiltSections, PromptSections } from './sections.js';
import { addedLines, dropsContent, withAdded } from './sections.js';
import type { ChatBaseline, TurnContext } from './store.js';
import {
  contextActor,
  loadBaseline,
  saveBaseline,
  saveTurnContext,
  scopeKey,
  turnContextText,
} from './store.js';

/** Builds the current sections. `memory` is a stored `context` Memory section to keep instead of building it again. */
export type BuildSections = (memory?: string) => Promise<BuiltSections>;

export type ChatContext = {
  baseline: ChatBaseline;
  /** The memory scope IDs the run can read now. */
  readable: ReadonlySet<string>;
  /** By message ID, the memories saved over, updated or forgotten after it in the chat, whose lines stored on it are no longer sent. */
  stale: ReadonlyMap<string, ReadonlySet<string>>;
  /** The turn context made by this run, to put before the turn's user message. */
  turn?: ModelMessage;
  /** The turn's own context, stored or made by this run, by message ID. */
  saved?: [string, TurnContext];
};

function lastUser(messages: readonly UIMessage[]): UIMessage | undefined {
  return [...messages].reverse().find(({ role }) => role === 'user');
}

function userText(message: UIMessage): string {
  return message.parts
    .flatMap((part) => (part.type === 'text' ? [part.text] : []))
    .join('\n')
    .trim();
}

function sameScopes(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((scope, index) => scope === b[index]);
}

const CHANGED = /^(Forgot memory|Updated) /;

const SAVED = /^Saved \[([^\]]+)\] /;

function changedId(name: string, input: unknown, output: string): string | undefined {
  if (name === 'memory_save') return SAVED.exec(output)?.[1];

  return ['memory_forget', 'memory_update'].includes(name) && CHANGED.test(output)
    ? String((input as { id: unknown }).id)
    : undefined;
}

function changedIn(message: UIMessage): string[] {
  return message.parts.flatMap((part) => {
    if (!isToolUIPart(part) || part.state !== 'output-available') return [];

    const id =
      typeof part.output === 'string'
        ? changedId(getToolName(part), part.input, part.output)
        : undefined;

    return id === undefined ? [] : [id];
  });
}

/**
 * By message ID, the memories a memory tool saved over, updated or forgot after that message. Lines stored on it before
 * the change are stale, while a line recalled after it, such as newer text edited elsewhere, is still sent.
 */
export function changedInChat(messages: readonly UIMessage[]): Map<string, ReadonlySet<string>> {
  const stale = new Map<string, Set<string>>();

  messages.forEach((message, index) => {
    for (const id of changedIn(message)) {
      for (const earlier of messages.slice(0, index)) {
        stale.set(earlier.id, (stale.get(earlier.id) ?? new Set()).add(id));
      }
    }
  });

  return stale;
}

const warned = new Set<string>();

function warnRebuilt(req: FrogBotRequest, agent: string): void {
  if (warned.has(agent)) return;

  warned.add(agent);

  req.frogbot.logger.warn(
    `[frogbot] Agent '${agent}' instructions changed a line mid-chat, so the chat's system prompt was rebuilt and missed the cache. Keep per-turn values, such as the time, out of \`instructions\`.`,
  );
}

/** Builds a new baseline from the current sections and stores it on the chat. */
export async function rebuildBaseline({
  req,
  chatId,
  compaction,
  scopes,
  build,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  compaction?: string;
  scopes: readonly string[];
  build: BuildSections;
}): Promise<ChatBaseline> {
  const { sections, profile } = await build();
  const actor = contextActor(req);
  const baseline: ChatBaseline = {
    id: generateId(),
    ...(compaction === undefined ? {} : { compaction }),
    ...(actor === undefined ? {} : { actor }),
    ...(profile ? { profile } : {}),
    scopes: [...scopes],
    sections,
  };

  await saveBaseline({ req, chatId, baseline });

  return baseline;
}

function sentSections(baseline: ChatBaseline, earlier: readonly TurnContext[]): PromptSections {
  return earlier
    .filter((context) => context.baseline === baseline.id)
    .reduce<PromptSections>(
      (state, { notices }) => withAdded(state, notices ?? {}),
      baseline.sections,
    );
}

/**
 * The run's author's baseline for the chat, and the context for the turn's user message when it has none stored yet:
 * lines added to the sections since the baseline, and recalled memories whose current line no stored turn context holds.
 *
 * The author's stored baseline is kept unless a compaction ran since, the readable scopes changed, or the current
 * sections drop a line it, or a notice sent against it, holds. Access wins over the cache.
 */
export async function startChatContext({
  req,
  agent,
  chatId,
  history,
  contexts,
  scopes,
  build,
  recall,
  repo,
}: {
  req: FrogBotRequest;
  /** The agent's slug, named in the warning when its instructions rebuild the prompt. */
  agent: string;
  chatId: DocID;
  history: UIMessage[];
  /** The turn contexts stored in the history, by message ID. */
  contexts: ReadonlyMap<string, TurnContext>;
  /** The memory scopes the run can read. */
  scopes: readonly MemoryResolvedScope[];
  build: BuildSections;
  /** Recalls memories for the query, leaving out the ones whose line, by ID, is already in the chat. */
  recall?: (query: string, exclude: ReadonlyMap<string, string>) => Promise<Memory[]>;
  /** Reads the chat repo's context. Called only when no turn context sent with the baseline holds it yet. */
  repo?: () => Promise<TurnContext['repo']>;
}): Promise<ChatContext> {
  const compacted = compactedHistory(history);
  const compaction = compactionEpoch(compacted);
  const stored = await loadBaseline({ req, chatId });
  const actor = contextActor(req);
  const earlier = compacted.messages.flatMap(({ id }) => contexts.get(id) ?? []);
  const scopeIds = new Map(scopes.map(({ scope, scopeId }) => [scope, scopeId]));
  const key = scopeKey(scopes);
  const readable = new Set(key);
  const stale = changedInChat(compacted.messages);

  const reusable =
    stored &&
    stored.compaction === compaction &&
    stored.actor === actor &&
    sameScopes(stored.scopes ?? [], key)
      ? stored
      : undefined;

  const built = await build(reusable?.profile ? reusable.sections.memory : undefined);
  const sections = built.sections;
  const sent = reusable && sentSections(reusable, earlier);

  if (sent && dropsContent({ agent: sent.agent ?? '' }, { agent: sections.agent ?? '' })) {
    warnRebuilt(req, agent);
  }

  const baseline =
    reusable && sent && !dropsContent(sent, sections)
      ? reusable
      : await rebuildBaseline({
          req,
          chatId,
          compaction,
          scopes: key,
          build: () => Promise.resolve(built),
        });

  const turn = lastUser(compacted.messages);

  if (!turn) return { baseline, readable, stale };

  const existing = contexts.get(turn.id);

  if (existing) return { baseline, readable, stale, saved: [turn.id, existing] };

  const notices = addedLines(sentSections(baseline, earlier), sections);
  const recalled = recall
    ? await recall(
        userText(turn),
        new Map(
          earlier.flatMap((context) => context.recalled?.map(({ id, line }) => [id, line]) ?? []),
        ),
      )
    : [];

  const repoContext =
    repo && !earlier.some((context) => context.repo && context.baseline === baseline.id)
      ? await repo()
      : undefined;

  const context: TurnContext = {
    baseline: baseline.id,
    ...(actor === undefined ? {} : { actor }),
    ...(repoContext ? { repo: repoContext } : {}),
    ...(Object.keys(notices).length === 0 ? {} : { notices }),
    ...(recalled.length === 0
      ? {}
      : {
          recalled: recalled.flatMap((memory) => {
            const scopeId = scopeIds.get(memory.scope);

            return scopeId === undefined
              ? []
              : [{ id: memory.id, scopeId, line: memoryLine(memory) }];
          }),
        }),
  };

  const text = turnContextText(context, { baseline: baseline.id, readable, stale }, turn.id);

  if (text === undefined) return { baseline, readable, stale };

  await saveTurnContext({ req, messageId: turn.id, context });

  return {
    baseline,
    readable,
    stale,
    turn: { role: 'user', content: text },
    saved: [turn.id, context],
  };
}

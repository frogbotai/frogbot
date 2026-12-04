import type { ModelMessage, UIMessage } from 'ai';
import { generateId } from 'ai';

import { compactedHistory, compactionEpoch } from '../../chat/compaction/history.js';
import type { DocID } from '../../collections/config/types.js';
import { memoryLine } from '../../memory/line.js';
import type { MemoryResolvedScope } from '../../memory/run-context.js';
import type { Memory } from '../../memory/types.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { BuiltSections, PromptSections } from './sections.js';
import { changedSections, dropsContent } from './sections.js';
import type { ChatBaseline, TurnContext } from './store.js';
import {
  contextActor,
  loadBaseline,
  saveBaseline,
  saveTurnContext,
  turnContextText,
} from './store.js';

/** Builds the current sections. `memory` is a stored `context` Memory section to keep instead of building it again. */
export type BuildSections = (memory?: string) => Promise<BuiltSections>;

export type ChatContext = {
  baseline: ChatBaseline;
  /** The memory scope IDs the run can read now. */
  readable: ReadonlySet<string>;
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
    .reduce<PromptSections>((state, { notices }) => ({ ...state, ...notices }), baseline.sections);
}

/**
 * The chat's baseline, and the context for the turn's user message when it has none stored yet: sections that
 * changed since the baseline, and memories recalled for it that no stored turn context holds.
 *
 * The stored baseline is kept unless a compaction ran since, another author's run built it, the readable scopes
 * changed, or the current sections drop a line it, or a notice sent against it, holds. Access wins over the cache.
 */
export async function startChatContext({
  req,
  chatId,
  history,
  contexts,
  scopes,
  build,
  recall,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  history: UIMessage[];
  /** The turn contexts stored in the history, by message ID. */
  contexts: ReadonlyMap<string, TurnContext>;
  /** The memory scopes the run can read. */
  scopes: readonly MemoryResolvedScope[];
  build: BuildSections;
  recall?: (query: string, exclude: ReadonlySet<string>) => Promise<Memory[]>;
}): Promise<ChatContext> {
  const compacted = compactedHistory(history);
  const compaction = compactionEpoch(compacted);
  const stored = await loadBaseline({ req, chatId });
  const actor = contextActor(req);
  const earlier = compacted.messages.flatMap(({ id }) => contexts.get(id) ?? []);
  const scopeIds = new Map(scopes.map(({ scope, scopeId }) => [scope, scopeId]));
  const readable = new Set(scopeIds.values());

  const reusable =
    stored &&
    stored.compaction === compaction &&
    stored.actor === actor &&
    sameScopes(stored.scopes ?? [], [...readable])
      ? stored
      : undefined;

  const built = await build(reusable?.profile ? reusable.sections.memory : undefined);
  const sections = built.sections;
  const baseline =
    reusable && !dropsContent(sentSections(reusable, earlier), sections)
      ? reusable
      : await rebuildBaseline({
          req,
          chatId,
          compaction,
          scopes: [...readable],
          build: () => Promise.resolve(built),
        });

  const turn = lastUser(compacted.messages);

  if (!turn) return { baseline, readable };

  const existing = contexts.get(turn.id);

  if (existing) return { baseline, readable, saved: [turn.id, existing] };

  const notices = changedSections(sentSections(baseline, earlier), sections);
  const recalled = recall
    ? await recall(
        userText(turn),
        new Set(earlier.flatMap((context) => context.recalled?.map(({ id }) => id) ?? [])),
      )
    : [];

  const context: TurnContext = {
    baseline: baseline.id,
    ...(actor === undefined ? {} : { actor }),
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

  const text = turnContextText(context, { baseline: baseline.id, readable });

  if (text === undefined) return { baseline, readable };

  await saveTurnContext({ req, messageId: turn.id, context });

  return {
    baseline,
    readable,
    turn: { role: 'user', content: text },
    saved: [turn.id, context],
  };
}

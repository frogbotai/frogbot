import type { ModelMessage, UIMessage } from 'ai';

import { compactedHistory, compactionEpoch } from '../../chat/compaction/history.js';
import type { DocID } from '../../collections/config/types.js';
import { memoryLine } from '../../memory/line.js';
import type { Memory } from '../../memory/types.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { PromptSections } from './sections.js';
import { changedSections } from './sections.js';
import type { ChatBaseline, TurnContext } from './store.js';
import {
  loadBaseline,
  loadTurnContexts,
  saveBaseline,
  saveTurnContext,
  turnContextText,
} from './store.js';

/** Builds the current sections. `memory` is the Memory section to keep instead of building it again. */
export type BuildSections = (memory?: string) => Promise<PromptSections>;

export type ChatContext = {
  baseline: ChatBaseline;
  /** The turn context made by this run, to put before the turn's user message. */
  turn?: ModelMessage;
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

/** Builds a new baseline from the current sections and stores it on the chat. */
export async function rebuildBaseline({
  req,
  chatId,
  compaction,
  build,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  compaction?: string;
  build: BuildSections;
}): Promise<ChatBaseline> {
  const baseline = { ...(compaction === undefined ? {} : { compaction }), sections: await build() };

  await saveBaseline({ req, chatId, baseline });

  return baseline;
}

/**
 * The chat's baseline, built when the chat has none or a compaction ran since, and the context for the turn's user
 * message when it has none stored yet: sections that changed since the baseline and the notices already sent, and
 * memories recalled for it that no stored turn context holds.
 */
export async function startChatContext({
  req,
  chatId,
  history,
  build,
  profile,
  recall,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  history: UIMessage[];
  build: BuildSections;
  /** Whether the Memory section comes from the adapter's `context`, so it is built only with the baseline. */
  profile: boolean;
  recall?: (query: string, exclude: ReadonlySet<string>) => Promise<Memory[]>;
}): Promise<ChatContext> {
  const compacted = compactedHistory(history);
  const compaction = compactionEpoch(compacted);
  const [stored, contexts] = await Promise.all([
    loadBaseline({ req, chatId }),
    loadTurnContexts({ req, chatId }),
  ]);

  const current = stored?.compaction === compaction ? stored : undefined;
  const sections = await build(profile ? current?.sections.memory : undefined);
  const baseline =
    current ??
    (await rebuildBaseline({ req, chatId, compaction, build: () => Promise.resolve(sections) }));

  const turn = lastUser(compacted.messages);

  if (!turn || contexts.has(turn.id)) return { baseline };

  const earlier = compacted.messages.flatMap(({ id }) => contexts.get(id) ?? []);
  const sent = earlier
    .filter((context) => context.compaction === compaction)
    .reduce<PromptSections>((state, { notices }) => ({ ...state, ...notices }), baseline.sections);

  const notices = changedSections(sent, sections);
  const recalled = recall
    ? await recall(
        userText(turn),
        new Set(earlier.flatMap((context) => context.recalled?.map(({ id }) => id) ?? [])),
      )
    : [];

  const context: TurnContext = {
    ...(compaction === undefined ? {} : { compaction }),
    ...(Object.keys(notices).length === 0 ? {} : { notices }),
    ...(recalled.length === 0
      ? {}
      : { recalled: recalled.map((memory) => ({ id: memory.id, line: memoryLine(memory) })) }),
  };

  const text = turnContextText(context, compaction);

  if (text === undefined) return { baseline };

  await saveTurnContext({ req, messageId: turn.id, context });

  return { baseline, turn: { role: 'user', content: text } };
}

import type { UIMessage } from 'ai';
import { generateId } from 'ai';

import { assertAgentAccess, assertChattable, getAgent } from '../../agents/service.js';
import type { DocID } from '../../collections/config/types.js';
import { frogbotError } from '../../errors/catalog.js';
import { startBeforeCompaction } from '../../memory/agent.js';
import { markMemoryAgentRun } from '../../memory/run-context.js';
import type { FrogBotRequest } from '../../types/request.js';
import { findWritableChat } from '../findChat.js';
import { loadChatHistory, persistTurnMessage } from '../turn/messages.js';
import { releaseIdleTurn } from '../turn/releaseIdleTurn.js';
import { assertStoredSelection, findGoverningSelection } from '../turn/selection.js';
import { claimTurn, holdsClaim, holdTurn } from '../turn/state.js';
import type { CompactionPart } from './history.js';
import { compact, createCompactionRun } from './run.js';

export type CompactChatResult = { message: UIMessage };

/**
 * Summarizes an idle chat now, whether or not automatic compaction is on, and stores the result as
 * an assistant message holding only the `manual` compaction part.
 */
export async function compactChat({
  req,
  chatId,
}: {
  req: FrogBotRequest;
  chatId: DocID;
}): Promise<CompactChatResult> {
  const chat = await findWritableChat({ req, chatId });
  const agent = getAgent({ req, slug: chat.agent ?? undefined });

  await assertAgentAccess({ req, agent });
  assertChattable({ agent });

  const claim = await claimTurn({ req, chatId: chat.id, from: 'idle', compacting: true });

  if (!claim) {
    throw frogbotError(
      'turn.in-progress',
      'This chat is busy. Compact it once the reply or the answer it waits for is done.',
    );
  }

  const lease = holdTurn({ req, claim });

  try {
    const config = req.frogbot.config.ai!;
    const { model } = await assertStoredSelection({
      agent,
      config,
      selection: await findGoverningSelection({ req, chatId: chat.id }),
      req,
    });

    let part: CompactionPart | undefined;

    const run = createCompactionRun({
      req,
      chatId: chat.id,
      config,
      tools: agent.aiAgent.tools,
      options: {
        history: await loadChatHistory({ req, chatId: chat.id, tools: agent.aiAgent.tools }),
        emit: (event) => {
          part = event.part;
        },
      },
      abortSignal: lease.signal,
      ...(agent.config.memory
        ? {
            beforeCompaction: (input) =>
              startBeforeCompaction(
                { req, agent: markMemoryAgentRun({ slug: agent.slug, chatId: chat.id }) },
                input,
              ),
          }
        : {}),
    });

    run.model = model;

    if (!(await compact(run, 'manual'))) {
      throw frogbotError(
        'turn.nothing-to-compact',
        'There is nothing to compact in this chat yet.',
      );
    }

    const message: UIMessage = { id: generateId(), role: 'assistant', parts: [part!] };

    const saved = await persistTurnMessage({
      req,
      chatId: chat.id,
      message,
      fence: () => holdsClaim({ req, claim }),
    });

    if (!saved) {
      throw frogbotError(
        'turn.in-progress',
        'This chat moved on while it was being compacted, so the summary was dropped. Compact it again.',
      );
    }

    return { message };
  } finally {
    lease.stop();

    await releaseIdleTurn({ req, claim, lease });
  }
}

import type { FrogBot } from '../../frogbot.js';
import { messageText } from '../messageText.js';
import { usesChatSearch } from './indexes.js';

const PAGE = 500;

/**
 * Fills the search text of messages stored before it existed, once an agent sets `chatSearch`.
 * Messages with no text get `''`, so each one is visited once and later boots find nothing.
 */
export async function backfillChatText(frogbot: FrogBot): Promise<void> {
  const chat = frogbot.config.chat;

  if (!chat.enabled || !usesChatSearch(frogbot.config.agents)) return;

  const collection = chat.messagesSlug;

  for (;;) {
    const { docs } = await frogbot.find({
      collection,
      where: { text: { exists: false } },
      select: { role: true, parts: true },
      sort: 'createdAt',
      limit: PAGE,
      depth: 0,
      overrideAccess: true,
    });

    try {
      for (const doc of docs) {
        await frogbot.update({
          collection,
          id: doc.id,
          data: { text: messageText({ role: doc.role, parts: doc.parts }) },
          depth: 0,
          overrideAccess: true,
        });
      }
    } catch (error) {
      frogbot.logger.warn(
        `[frogbot] Chat search could not fill the text of older messages: ${error instanceof Error ? error.message : String(error)}`,
      );

      return;
    }

    if (docs.length < PAGE) return;
  }
}

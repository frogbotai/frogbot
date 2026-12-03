import type { FrogBot } from '../../frogbot.js';
import { messageText } from '../messageText.js';
import { usesChatSearch } from './indexes.js';

const PAGE = 500;

/**
 * Fills the search text of messages stored before it existed, once an agent sets `chatSearch`.
 * Messages with no text get `''`, so each one is visited once. A message that fails to save is
 * logged and skipped, and the rest are still filled.
 */
export async function backfillChatText(frogbot: FrogBot): Promise<void> {
  const chat = frogbot.config.chat;

  if (!chat.enabled || !usesChatSearch(frogbot.config.agents)) return;

  const collection = chat.messagesSlug;
  const failed: (number | string)[] = [];

  for (;;) {
    const { docs } = await frogbot.find({
      collection,
      where: {
        and: [{ text: { exists: false } }, ...(failed.length ? [{ id: { not_in: failed } }] : [])],
      },
      select: { role: true, parts: true },
      sort: 'createdAt',
      limit: PAGE,
      depth: 0,
      overrideAccess: true,
    });

    for (const doc of docs) {
      try {
        await frogbot.update({
          collection,
          id: doc.id,
          data: { text: messageText({ role: doc.role, parts: doc.parts }) },
          depth: 0,
          overrideAccess: true,
        });
      } catch (error) {
        failed.push(doc.id);

        frogbot.logger.warn(
          `[frogbot] Chat search could not fill the text of message '${String(doc.id)}', so it stays unsearchable: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    if (docs.length < PAGE) return;
  }
}

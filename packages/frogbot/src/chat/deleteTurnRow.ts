import type { CollectionAfterDeleteHook, CollectionConfig } from '../collections/config/types.js';
import { transactionEnded } from '../jobs/transactions.js';
import { CHAT_TURNS_SLUG } from './collections/turns.js';

/**
 * Deletes a chat's turn row once the chat's deletion commits. A running turn keeps writing that row,
 * so deleting it in the same transaction would make the chat's deletion fail on a write conflict.
 */
export function withTurnRowDelete(config: CollectionConfig): CollectionConfig {
  return {
    ...config,
    hooks: {
      ...config.hooks,
      afterDelete: [...(config.hooks?.afterDelete ?? []), deleteTurnRow],
    },
  };
}

const deleteTurnRow: CollectionAfterDeleteHook = ({ id, req }) => {
  void transactionEnded(req)
    .then(async (committed) => {
      if (!committed) return;

      await req.frogbot.delete({
        collection: CHAT_TURNS_SLUG,
        where: { id: { equals: String(id) } },
        req: await req.frogbot.createRequest({}),
        overrideAccess: true,
        disableTransaction: true,
      });
    })
    .catch((error: unknown) => {
      req.frogbot.logger.error(
        { err: error, chatId: id },
        "[frogbot] Failed to delete a deleted chat's turn row.",
      );
    });
};

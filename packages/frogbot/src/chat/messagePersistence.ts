import type { LanguageModelUsage, UIMessage } from 'ai';

import { toHookUsage } from '../ai/hooks.js';
import type { DocID } from '../collections/config/types.js';
import type { FrogBotRequest } from '../types/request.js';
import type { MessageUsage } from './collections/messages.js';
import { generateChatTitle } from './title.js';
import { messagesConfig, persistTurnMessage } from './turn/messages.js';

export type PersistAssistantMessageProps = {
  req: FrogBotRequest;
  chatId: DocID;
  message: UIMessage;
  history?: UIMessage[];
  mainModel?: string;
  createdAt?: string;
  /** Saves the reply only while it answers true, as `persistTurnMessage` describes. */
  fence?: () => Promise<boolean>;
};

export function createMessageUsage(
  usage: LanguageModelUsage,
  model: string,
  lastStepInputTokens?: number,
): MessageUsage | undefined {
  const tokens = toHookUsage(usage);
  if (!tokens) return undefined;

  return {
    inputTokens: tokens.inputTokens,
    outputTokens: tokens.outputTokens,
    totalTokens: tokens.totalTokens,
    reasoningTokens: tokens.reasoningTokens,
    cachedInputTokens: tokens.cachedInputTokens,
    ...(lastStepInputTokens === undefined ? {} : { lastStepInputTokens }),
    model,
    provider: model.split('/', 1)[0],
  };
}

export async function persistAssistantMessage({
  req,
  chatId,
  message,
  history,
  mainModel,
  createdAt,
  fence,
}: PersistAssistantMessageProps): Promise<void> {
  if (!(await persistTurnMessage({ req, chatId, message, createdAt, fence }))) return;

  await req.frogbot.update({
    collection: messagesConfig(req).chatsSlug,
    id: chatId,
    data: { lastMessageAt: new Date().toISOString() },
    req,
    overrideAccess: true,
  });

  if (history && mainModel) {
    void generateChatTitle({
      req: await req.frogbot.createRequest({ user: req.user, context: req.context }),
      chatId,
      history,
      mainModel,
      assistantMessage: message,
    });
  }
}

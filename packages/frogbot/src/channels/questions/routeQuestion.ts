import type { ActionEvent, Message as ChatMessage, ModalSubmitEvent } from 'chat';

import type { DocID } from '../../collections/config/types.js';
import type { FrogBot } from '../../frogbot.js';
import type { ChannelConversationBinding } from '../types.js';
import type { AuthorizedChannelRequest } from './handleQuestionInteraction.js';
import { handleQuestionInteraction } from './handleQuestionInteraction.js';
import { decodeQuestionModalMetadata } from './questionModalMetadata.js';

export async function routeQuestionAction({
  binding,
  event,
  frogbot,
}: {
  binding: ChannelConversationBinding;
  event: ActionEvent;
  frogbot: FrogBot;
}): Promise<void> {
  if (!binding.questions || !event.threadId || !event.messageId) return;

  const candidates = await binding.questions.store.findByMessage({
    threadId: event.threadId,
    messageId: event.messageId,
  });

  await handleQuestionInteraction({
    author: event.user,
    binding,
    candidates,
    frogbot,
    interaction: { type: 'action', event },
    target: event.messageId,
  });
}

export async function routeQuestionModalSubmit({
  binding,
  event,
  frogbot,
}: {
  binding: ChannelConversationBinding;
  event: ModalSubmitEvent;
  frogbot: FrogBot;
}): Promise<void> {
  if (!binding.questions) return;

  const locator =
    event.relatedThread && event.relatedMessage
      ? { threadId: event.relatedThread.id, messageId: event.relatedMessage.id }
      : decodeQuestionModalMetadata(event.privateMetadata);

  if (!locator) return;

  const candidates = await binding.questions.store.findByMessage(locator);

  await handleQuestionInteraction({
    author: event.user,
    binding,
    candidates,
    frogbot,
    interaction: { type: 'modalSubmit', event },
    target: locator.messageId,
  });
}

/** Takes a chat message as an answer. `false` when it answers no question. */
export async function routeQuestionReply({
  binding,
  chatId,
  frogbot,
  message,
  request,
}: {
  binding: ChannelConversationBinding;
  chatId: DocID;
  frogbot: FrogBot;
  message: ChatMessage;
  request: AuthorizedChannelRequest;
}): Promise<boolean> {
  if (!binding.questions) return false;

  return handleQuestionInteraction({
    author: message.author,
    binding,
    candidates: await binding.questions.store.findByChat({ chatId }),
    frogbot,
    interaction: { type: 'message', message },
    request,
  });
}

import { createTelegramAdapter } from '@chat-adapter/telegram';
import { definePiece, type PieceChannel } from 'frogbot/pieces';
import type { z } from 'zod';

import {
  answerCallbackQuery,
  createInviteLink,
  customApiCall,
  deleteMessage,
  editMessageText,
  forwardMessage,
  getChat,
  getChatMember,
  getFile,
  pinMessage,
  sendAudio,
  sendChatAction,
  sendDocument,
  sendLocation,
  sendMedia,
  sendMediaGroup,
  sendPoll,
  sendTextMessage,
  unpinMessage,
} from './actions/index.js';
import { createTelegramBotClient, type TelegramBotClient } from './client.js';
import { telegramBotAuth, telegramBotOptions } from './config.js';
import { telegramQuestions } from './questions/index.js';
import { newUpdate } from './triggers/newUpdate.js';
import { telegramWebhook } from './webhook.js';

const telegramBotChannel = {
  adapter({ auth, options }) {
    if (!options.webhookSecret) {
      throw new Error('Telegram channels require a webhookSecret option.');
    }

    return createTelegramAdapter({
      botToken: auth.botToken,
      secretToken: options.webhookSecret,
      userName: options.botUsername,
      allowedUserIds: options.allowedUserIds,
      mode: 'webhook',
    });
  },
  identity() {
    return Promise.resolve(null);
  },
  questions: telegramQuestions,
} satisfies PieceChannel<
  z.output<typeof telegramBotAuth>,
  z.output<typeof telegramBotOptions>,
  TelegramBotClient
>;

export const createTelegramBot = definePiece({
  slug: 'telegramBot',
  label: 'Telegram',
  icon: 'brand-telegram',
  admin: { description: 'Build chatbots and respond to Telegram updates', group: 'Communication' },
  auth: telegramBotAuth,
  options: telegramBotOptions,
  client: createTelegramBotClient,
  webhook: telegramWebhook,
  channel: telegramBotChannel,
  actions: [
    sendTextMessage,
    sendMedia,
    sendDocument,
    sendAudio,
    sendLocation,
    sendMediaGroup,
    sendPoll,
    sendChatAction,
    editMessageText,
    deleteMessage,
    forwardMessage,
    pinMessage,
    unpinMessage,
    getChat,
    getChatMember,
    getFile,
    createInviteLink,
    answerCallbackQuery,
    customApiCall,
  ],
  triggers: [newUpdate],
});

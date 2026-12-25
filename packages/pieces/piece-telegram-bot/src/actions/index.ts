import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { telegramValue } from '../client.js';
import { defineAction, defineCustomApiCall, telegramAction } from '../define.js';
import { callWithFile, mediaSource } from '../files.js';
import {
  chatId,
  messageId,
  messageOptions,
  parseMode,
  replyMarkup,
  replyOptions,
  response,
} from '../schemas.js';

export const sendTextMessage = defineAction({
  slug: 'sendTextMessage',
  label: { en: 'Send message' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'sent a Telegram message' : `sent ${calls.length} Telegram messages`,
  description: 'Send a text message through a Telegram bot.',
  input: z.object({
    chatId,
    message: z.string(),
    parseMode,
    disableWebPagePreview: z.boolean().default(false),
    ...replyOptions,
  }),
  output: response,
  idempotent: false,
  async run({ client, input, signal }) {
    const { message, ...options } = input;
    const body = { ...options, text: message };

    return response.parse(await client.call('sendMessage', telegramValue(body), signal));
  },
});

export const sendMedia = defineAction({
  slug: 'sendMedia',
  label: { en: 'Send media' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `sent a Telegram ${calls[0].input.mediaType}`
      : `sent ${calls.length} Telegram media messages`,
  description: 'Send a photo, video, sticker, or animation.',
  input: z.object({
    chatId,
    mediaType: z.enum(['photo', 'video', 'sticker', 'animation']),
    media: mediaSource,
    message: z.string().optional(),
    parseMode,
    ...replyOptions,
  }),
  output: response,
  idempotent: false,
  async run({ client, input, req, signal, overrideAccess }) {
    const { mediaType, media, message, ...options } = input;
    const method = {
      photo: 'sendPhoto',
      video: 'sendVideo',
      sticker: 'sendSticker',
      animation: 'sendAnimation',
    }[mediaType];

    const body = { ...options, [mediaType]: media, caption: message };

    return callWithFile({
      client,
      req,
      signal,
      overrideAccess,
      method,
      body,
      field: mediaType,
    });
  },
});

export const sendDocument = defineAction({
  slug: 'sendDocument',
  label: { en: 'Send document' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'sent a Telegram document' : `sent ${calls.length} Telegram documents`,
  description: 'Send a document to a Telegram chat.',
  input: z.object({
    chatId,
    document: mediaSource,
    caption: z.string().optional(),
    parseMode,
    ...replyOptions,
  }),
  output: response,
  idempotent: false,
  async run({ client, input, req, signal, overrideAccess }) {
    return callWithFile({
      client,
      req,
      signal,
      overrideAccess,
      method: 'sendDocument',
      body: input,
      field: 'document',
    });
  },
});

export const sendAudio = defineAction({
  slug: 'sendAudio',
  label: { en: 'Send audio' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.title,
          (title) => `sent Telegram audio ${title}`,
          'sent a Telegram audio file',
        )
      : `sent ${calls.length} Telegram audio files`,
  description: 'Send an audio file to a Telegram chat.',
  input: z.object({
    chatId,
    audio: mediaSource,
    caption: z.string().optional(),
    parseMode,
    duration: z.number().int().nonnegative().optional(),
    performer: z.string().optional(),
    title: z.string().optional(),
    thumbnail: z.string().optional(),
    ...replyOptions,
  }),
  output: response,
  idempotent: false,
  async run({ client, input, req, signal, overrideAccess }) {
    return callWithFile({
      client,
      req,
      signal,
      overrideAccess,
      method: 'sendAudio',
      body: input,
      field: 'audio',
    });
  },
});

export const sendLocation = telegramAction({
  slug: 'sendLocation',
  label: { en: 'Send location' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'sent a Telegram location' : `sent ${calls.length} Telegram locations`,
  description: 'Send a geographic location to a Telegram chat.',
  method: 'sendLocation',
  input: z.object({
    chatId,
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    horizontalAccuracy: z.number().min(0).max(1500).optional(),
    livePeriod: z.number().int().min(60).max(86400).optional(),
    heading: z.number().int().min(1).max(360).optional(),
    proximityAlertRadius: z.number().int().min(1).max(100000).optional(),
    ...replyOptions,
  }),
});

const mediaGroupItem = z.object({
  type: z.enum(['photo', 'video', 'audio', 'document']),
  media: z.string().min(1),
  caption: z.string().optional(),
  parseMode: z.enum(['MarkdownV2', 'HTML']).optional(),
});

export const sendMediaGroup = telegramAction({
  slug: 'sendMediaGroup',
  label: { en: 'Send media group' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `sent a Telegram album of ${calls[0].input.media.length} items`
      : `sent ${calls.length} Telegram albums`,
  description: 'Send an album of two to ten media items.',
  method: 'sendMediaGroup',
  input: z.object({ chatId, media: z.array(mediaGroupItem).min(2).max(10), ...messageOptions }),
});

export const sendPoll = telegramAction({
  slug: 'sendPoll',
  label: { en: 'Send poll' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'sent a Telegram poll' : `sent ${calls.length} Telegram polls`,
  description: 'Send a native Telegram poll.',
  method: 'sendPoll',
  input: z.object({
    chatId,
    question: z.string().min(1).max(300),
    options: z.array(z.string().min(1).max(100)).min(2).max(12),
    isAnonymous: z.boolean().default(true),
    type: z.enum(['regular', 'quiz']).default('regular'),
    allowsMultipleAnswers: z.boolean().default(false),
    correctOptionId: z.number().int().nonnegative().optional(),
    explanation: z.string().max(200).optional(),
    explanationParseMode: z.enum(['MarkdownV2', 'HTML']).optional(),
    openPeriod: z.number().int().min(5).max(600).optional(),
    closeDate: z.number().int().optional(),
    isClosed: z.boolean().default(false),
    ...replyOptions,
  }),
});

export const sendChatAction = telegramAction({
  slug: 'sendChatAction',
  label: { en: 'Send chat action' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'set a Telegram chat status'
      : `set Telegram chat status ${calls.length} times`,
  description: 'Show a temporary bot activity status in a chat.',
  method: 'sendChatAction',
  input: z.object({
    chatId,
    messageThreadId: z.number().int().optional(),
    action: z.enum([
      'typing',
      'upload_photo',
      'record_video',
      'upload_video',
      'record_voice',
      'upload_voice',
      'upload_document',
      'choose_sticker',
      'find_location',
      'record_video_note',
      'upload_video_note',
    ]),
  }),
});

export const editMessageText = telegramAction({
  slug: 'editMessageText',
  label: { en: 'Edit message' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'edited a Telegram message' : `edited ${calls.length} Telegram messages`,
  description: 'Edit a previously sent message.',
  method: 'editMessageText',
  input: z
    .object({
      chatId: chatId.optional(),
      messageId: messageId.optional(),
      inlineMessageId: z.string().optional(),
      text: z.string(),
      parseMode,
      replyMarkup,
    })
    .refine(
      ({ chatId, messageId, inlineMessageId }) =>
        inlineMessageId !== undefined
          ? chatId === undefined && messageId === undefined
          : chatId !== undefined && messageId !== undefined,
      { message: 'Provide inlineMessageId or both chatId and messageId.' },
    ),
});

export const deleteMessage = telegramAction({
  slug: 'deleteMessage',
  label: { en: 'Delete message' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'deleted a Telegram message' : `deleted ${calls.length} Telegram messages`,
  description: 'Delete a message.',
  method: 'deleteMessage',
  input: z.object({ chatId, messageId }),
});

export const forwardMessage = telegramAction({
  slug: 'forwardMessage',
  label: { en: 'Forward message' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'forwarded a Telegram message'
      : `forwarded ${calls.length} Telegram messages`,
  description: 'Forward a message to another chat.',
  method: 'forwardMessage',
  input: z.object({ chatId, fromChatId: chatId, messageId, ...messageOptions }),
});

export const pinMessage = telegramAction({
  slug: 'pinMessage',
  label: { en: 'Pin message' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'pinned a Telegram message' : `pinned ${calls.length} Telegram messages`,
  description: 'Pin a message in a chat.',
  method: 'pinChatMessage',
  input: z.object({ chatId, messageId, disableNotification: z.boolean().default(false) }),
});

export const unpinMessage = telegramAction({
  slug: 'unpinMessage',
  label: { en: 'Unpin message' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'unpinned a Telegram message'
      : `unpinned ${calls.length} Telegram messages`,
  description: 'Unpin a message or the most recently pinned message.',
  method: 'unpinChatMessage',
  input: z.object({ chatId, messageId: messageId.optional() }),
});

export const getChat = telegramAction({
  slug: 'getChat',
  label: { en: 'Get chat' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'got a Telegram chat' : `got ${calls.length} Telegram chats`,
  description: 'Get current information about a chat.',
  method: 'getChat',
  input: z.object({ chatId }),
});

export const getChatMember = telegramAction({
  slug: 'getChatMember',
  label: { en: 'Get chat member' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'got a Telegram chat member' : `got ${calls.length} Telegram chat members`,
  description: 'Get information about a member of a chat.',
  method: 'getChatMember',
  input: z.object({ chatId, userId: z.number().int().positive() }),
});

const getFileOutput = z.object({
  fileInfo: z
    .object({
      file_id: z.string(),
      file_unique_id: z.string(),
      file_size: z.number().optional(),
      file_path: z.string().optional(),
    })
    .passthrough(),
  fileUrl: z.string().optional(),
  fileContentBase64: z.string().optional(),
});

export const getFile = defineAction({
  slug: 'getFile',
  label: { en: 'Get file' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'got a Telegram file' : `got ${calls.length} Telegram files`,
  description: 'Get file metadata and optionally download its content.',
  input: z.object({ fileId: z.string().min(1), download: z.boolean().default(false) }),
  output: getFileOutput,
  idempotent: true,
  async run({ client, input, signal }) {
    const telegramResponse = await client.call('getFile', { file_id: input.fileId }, signal);
    const fileInfo = getFileOutput.shape.fileInfo.parse(telegramResponse.result);
    const fileUrl = fileInfo.file_path ? client.fileUrl(fileInfo.file_path) : undefined;
    const fileContentBase64 =
      input.download && fileInfo.file_path
        ? await client.downloadFile(fileInfo.file_path, signal)
        : undefined;

    return { fileInfo, fileUrl, fileContentBase64 };
  },
});

export const createInviteLink = telegramAction({
  slug: 'createInviteLink',
  label: { en: 'Create invite link' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `created Telegram invite link ${name}`,
          'created a Telegram invite link',
        )
      : `created ${calls.length} Telegram invite links`,
  description: 'Create an additional invite link for a chat.',
  method: 'createChatInviteLink',
  input: z.object({
    chatId,
    name: z.string().max(32).optional(),
    expireDate: z.number().int().optional(),
    memberLimit: z.number().int().min(1).max(99999).optional(),
    createsJoinRequest: z.boolean().default(false),
  }),
});

export const answerCallbackQuery = telegramAction({
  slug: 'answerCallbackQuery',
  label: { en: 'Answer callback query' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'answered a Telegram button press'
      : `answered ${calls.length} Telegram button presses`,
  description: 'Answer an inline keyboard callback query.',
  method: 'answerCallbackQuery',
  input: z.object({
    callbackQueryId: z.string().min(1),
    text: z.string().max(200).optional(),
    showAlert: z.boolean().default(false),
    url: z.string().url().optional(),
    cacheTime: z.number().int().nonnegative().default(0),
  }),
});

export const customApiCall = defineCustomApiCall({
  name: 'Telegram',
  baseUrl: (client) => client.apiUrl,
  path: /^\/[A-Za-z][A-Za-z0-9_]*$/,
  authorize: ({ client, url }) => client.authorize(url),
  check({ body }) {
    if (body && typeof body === 'object' && 'ok' in body && body.ok === false) {
      const description = 'description' in body ? String(body.description) : 'unknown error';

      throw new Error(`Telegram API error: ${description}`);
    }
  },
});

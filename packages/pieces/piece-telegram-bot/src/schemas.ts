import { z } from 'zod';

export const chatId = z.union([z.string(), z.number()]).meta({ label: 'Chat ID' });
export const messageId = z.number().int().meta({ label: 'Message ID' });
export const parseMode = z.enum(['MarkdownV2', 'HTML', 'None']).default('MarkdownV2');
export const replyMarkup = z.record(z.string(), z.json()).optional();
export const response = z
  .object({
    ok: z.literal(true),
    result: z.unknown().optional(),
  })
  .passthrough();

export const messageOptions = {
  messageThreadId: z.number().int().optional(),
  disableNotification: z.boolean().default(false),
  protectContent: z.boolean().default(false),
};

export const replyOptions = {
  ...messageOptions,
  replyToMessageId: z.number().int().optional(),
  replyMarkup,
};

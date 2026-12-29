import { timingSafeEqual } from 'node:crypto';

import type { PieceWebhook } from 'frogbot/pieces';

import type { TelegramBotOptions } from './config.js';

export const telegramWebhook = {
  verify({ req, options }) {
    if (!options.webhookSecret) return Promise.resolve(false);

    const supplied = req.headers.get('x-telegram-bot-api-secret-token');

    if (!supplied) return Promise.resolve(false);

    const suppliedBytes = Buffer.from(supplied);
    const expectedBytes = Buffer.from(options.webhookSecret);

    return Promise.resolve(
      suppliedBytes.length === expectedBytes.length &&
        timingSafeEqual(suppliedBytes, expectedBytes),
    );
  },
  parse: () => ({ event: 'update' }),
} satisfies PieceWebhook<TelegramBotOptions>;

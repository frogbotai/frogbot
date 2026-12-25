import { hmacMatches, type PieceWebhook } from 'frogbot/pieces';

import type { XeroOptions } from './config.js';

export const xeroWebhook: PieceWebhook<XeroOptions> = {
  async verify({ req, options }) {
    if (!options.webhookKey || !req.arrayBuffer) return false;

    try {
      return hmacMatches({
        secret: options.webhookKey,
        body: Buffer.from(await req.arrayBuffer()),
        signature: req.headers.get('x-xero-signature'),
        encoding: 'base64',
      });
    } catch {
      return false;
    }
  },
  parse() {
    return { event: 'xero.events' };
  },
};

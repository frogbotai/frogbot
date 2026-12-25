import { hmacMatches, type PieceWebhook } from 'frogbot/pieces';

import type { PagerdutyOptions } from './config.js';

export const pagerdutyWebhook: PieceWebhook<PagerdutyOptions> = {
  async verify({ req, options }) {
    const { signingSecret } = options;
    const header = req.headers.get('x-pagerduty-signature');

    if (!signingSecret || !header || !req.arrayBuffer) return false;

    try {
      const body = Buffer.from(await req.arrayBuffer());

      if (body.length === 0) return false;

      const signatures = header
        .split(',')
        .map((value) => value.trim())
        .filter((value) => value.startsWith('v1='))
        .map((value) => value.slice(3));

      return signatures.some((signature) =>
        hmacMatches({ secret: signingSecret, body, signature, encoding: 'hex' }),
      );
    } catch {
      return false;
    }
  },
};

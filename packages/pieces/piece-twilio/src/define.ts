import { createPieceHelpers } from 'frogbot/pieces';

import type { TwilioClient } from './client.js';

export const { defineAction, definePollingTrigger, defineCustomApiCall } =
  createPieceHelpers<TwilioClient>();

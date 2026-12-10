import { createPieceHelpers } from 'frogbot/pieces';

import type { GitlabClient } from './client.js';
import type { GitlabOptions } from './config.js';

export const { defineAction, defineCustomApiCall, defineWebhookTrigger } = createPieceHelpers<
  GitlabClient,
  GitlabOptions
>();

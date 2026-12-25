import { createPieceHelpers } from 'frogbot/pieces';

import type { FrontClient } from './client.js';

export const { defineAction, definePollingTrigger } = createPieceHelpers<FrontClient>();

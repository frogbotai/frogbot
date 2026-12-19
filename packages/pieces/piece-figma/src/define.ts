import { createPieceHelpers } from 'frogbot/pieces';

import type { FigmaClient } from './client.js';

export const { defineAction, defineCustomApiCall } = createPieceHelpers<FigmaClient>();

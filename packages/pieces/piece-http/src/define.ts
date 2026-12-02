import { createPieceHelpers } from 'frogbot/pieces';

import type { HttpOptions } from './config.js';

export const { defineAction } = createPieceHelpers<undefined, HttpOptions>();

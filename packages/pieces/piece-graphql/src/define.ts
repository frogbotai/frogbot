import { createPieceHelpers } from 'frogbot/pieces';

import type { GraphqlOptions } from './config.js';

export const { defineAction } = createPieceHelpers<undefined, GraphqlOptions>();

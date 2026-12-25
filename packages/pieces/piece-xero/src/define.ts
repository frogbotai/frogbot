import { createPieceHelpers } from 'frogbot/pieces';

import { type XeroClient, xeroRecord } from './client.js';
import type { XeroOptions } from './config.js';
import { tenantOptions } from './options.js';

export const { defineAction, defineAppTrigger, defineCustomApiCall, definePollingTrigger } =
  createPieceHelpers<XeroClient, XeroOptions>();

export const apiDefaults = {
  output: xeroRecord,
  idempotent: false,
  options: { tenantId: tenantOptions },
};

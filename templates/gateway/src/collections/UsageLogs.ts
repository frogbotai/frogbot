import type { CollectionConfig } from 'frogbot';

import { usageAccess } from '../roles';

/** FrogBot's log of every AI call, adopted here only to scope who reads it. */
export const UsageLogs: CollectionConfig = {
  slug: 'usage-logs',
  usageLog: true,
  access: { read: usageAccess },
  fields: [],
};

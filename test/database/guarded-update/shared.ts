import type { CollectionConfig } from 'frogbot';

import { openAccess } from '../../__helpers/shared/buildTestConfig.js';

export const dealsSlug = 'deals';

export const tasksSlug = 'tasks';

/** A save whose `context.pause` is set waits on it in `beforeChange`, after its read and before its write. */
export type Pause = { reached: () => void; release: Promise<void> };

const fields: CollectionConfig['fields'] = [
  { name: 'title', type: 'text' },
  { name: 'closeDate', type: 'date' },
  { name: 'stage', type: 'select', options: ['qualified', 'proposal', 'won'] },
  { name: 'amount', type: 'number' },
  { name: 'secret', type: 'text', access: { read: () => false } },
];

const hooks: CollectionConfig['hooks'] = {
  beforeChange: [
    async ({ data, context }) => {
      const pause = context.pause as Pause | undefined;

      if (pause) {
        pause.reached();
        await pause.release;
      }

      return data;
    },
  ],
};

export const collections: CollectionConfig[] = [
  { slug: dealsSlug, access: openAccess, versions: { drafts: true }, hooks, fields },
  { slug: tasksSlug, access: openAccess, hooks, fields },
];

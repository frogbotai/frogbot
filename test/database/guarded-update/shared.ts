import type { CollectionConfig } from 'frogbot';

import { openAccess } from '../../__helpers/shared/buildTestConfig.js';

export const dealsSlug = 'deals';

export const tasksSlug = 'tasks';

export const notesSlug = 'notes';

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
    async ({ data, context, collection, originalDoc, req }) => {
      const pause = context.pause as Pause | undefined;

      if (pause) {
        pause.reached();
        await pause.release;
      }

      if (context.nestedSave && originalDoc) {
        await req.frogbot.update({
          collection: collection.slug as typeof dealsSlug,
          id: originalDoc.id,
          data: { title: 'Saved by a hook' },
          draft: Boolean(collection.versions?.drafts),
          overrideAccess: true,
        });
      }

      return data;
    },
  ],
};

export const collections: CollectionConfig[] = [
  { slug: dealsSlug, access: openAccess, versions: { drafts: true }, hooks, fields },
  { slug: tasksSlug, access: openAccess, hooks, fields },
  {
    slug: notesSlug,
    access: openAccess,
    hooks,
    fields: [{ name: 'title', type: 'text', localized: true }],
  },
];

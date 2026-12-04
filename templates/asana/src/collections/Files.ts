import type { CollectionConfig } from 'frogbot';

/** Drive's file store. Who reads or edits each file comes from its owner and Drive's sharing. */
export const Files: CollectionConfig = {
  slug: 'files',
  admin: { icon: 'file' },
  file: true,
  fields: [],
};

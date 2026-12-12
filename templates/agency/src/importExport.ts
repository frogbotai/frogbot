import type { ImportExportPluginOptions } from '@frogbotai/plugin-import-export';
import type { Where } from 'frogbot';

import { isManager, MONEY_COLLECTIONS } from './roles';

/** Imports and exports run at once, so a CSV lands as soon as it is saved. */
const importable = [
  'projects',
  'tasks',
  'meetings',
  'clients',
  'contacts',
  'deals',
  'time-entries',
  'invoices',
].map((slug) => ({
  slug,
  import: { disableJobsQueue: true },
  export: { disableJobsQueue: true },
}));

type CollectionOverride = NonNullable<
  ImportExportPluginOptions['overrideImportCollection']
>;

/**
 * Anyone signed in runs an import or export. Admins and managers read and delete every run; anyone
 * else reads only their own, and never a run of deals or invoices, since its file holds them.
 */
export const managedRuns: CollectionOverride = ({ collection }) => ({
  ...collection,
  access: {
    ...collection.access,
    read: ({ req }): boolean | Where => {
      if (!req.user) return false;
      if (isManager(req.user)) return true;

      return {
        and: [
          { 'createdBy.value': { equals: req.user.id } },
          { collectionSlug: { not_in: MONEY_COLLECTIONS } },
        ],
      };
    },
    delete: ({ req }) => isManager(req.user),
  },
});

/** CSV and JSON import and export for every record collection. */
export const importExport: ImportExportPluginOptions = {
  collections: importable,
  overrideExportCollection: managedRuns,
  overrideImportCollection: managedRuns,
};

import type {
  ImportExportCollectionOverride,
  ImportExportPluginOptions,
} from '@frogbotai/plugin-import-export';
import { allow } from '@frogbotai/plugin-roles';
import type { Where } from 'frogbot';

import { MONEY_COLLECTIONS } from './roles';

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

/**
 * Anyone signed in runs an import or export. Admins and managers read and delete every run; anyone
 * else reads only their own, and never a run of deals or invoices, since its file holds them.
 */
export const managedRuns: ImportExportCollectionOverride = ({
  collection,
}) => ({
  ...collection,
  access: {
    ...collection.access,
    read: allow('admin', 'manager', ({ req }): Where => ({
      and: [
        { 'createdBy.value': { equals: req.user?.id } },
        { collectionSlug: { not_in: MONEY_COLLECTIONS } },
      ],
    })),
    delete: allow('admin', 'manager'),
  },
});

/** CSV and JSON import and export for every record collection. */
export const importExport: ImportExportPluginOptions = {
  collections: importable,
  overrideExportCollection: managedRuns,
  overrideImportCollection: managedRuns,
};

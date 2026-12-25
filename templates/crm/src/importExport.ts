import type {
  ImportExportCollectionOverride,
  ImportExportPluginOptions,
} from '@frogbotai/plugin-import-export';
import { allow } from '@frogbotai/plugin-roles';

/** Imports and exports run at once, so a CSV lands as soon as it is saved. */
const importable = [
  'companies',
  'contacts',
  'deals',
  'activities',
  'tasks',
].map((slug) => ({
  slug,
  import: { disableJobsQueue: true },
  export: { disableJobsQueue: true },
}));

/** Anyone signed in runs an import or export; only admins and managers delete one. */
export const managedRuns: ImportExportCollectionOverride = ({
  collection,
}) => ({
  ...collection,
  access: {
    ...collection.access,
    delete: allow('admin', 'manager'),
  },
});

/** CSV and JSON import and export for every record collection. */
export const importExport: ImportExportPluginOptions = {
  collections: importable,
  overrideExportCollection: managedRuns,
  overrideImportCollection: managedRuns,
};

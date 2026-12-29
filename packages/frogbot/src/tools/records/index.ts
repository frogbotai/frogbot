import { describeCollection } from './describe.js';
import { aggregateRecords, countRecords, findRecords, getRecord, openRecord } from './read.js';
import { type RecordToolsOptions, setup } from './shared.js';
import { createRecord, deleteRecords, updateRecords } from './write.js';

export type { DescribedCollection, DescribedField, RecordPermission } from './describe.js';
export { describeCollection } from './describe.js';
export type { OpenRecordOptions, OpenRecordOutput, RecordAggregate } from './read.js';
export { aggregateRecords, countRecords, findRecords, getRecord, openRecord } from './read.js';
export type { RecordDoc, RecordToolOptions, RecordToolsOptions } from './shared.js';
export { createRecord, deleteRecords, updateRecords } from './write.js';

/**
 * Every record tool for the listed collections: `describe_collection`, `find_records`,
 * `get_record`, `open_record`, `count_records`, `aggregate_records`, `create_record`,
 * `update_records` and `delete_records`. Each call runs as the run's user, so the agent can do only what that person
 * may do; trusted runs (`overrideAccess`) skip access. `approval` applies to the three writes,
 * which ask by default. For one tool, call its own function, such as `findRecords`.
 */
export function recordTools(options: RecordToolsOptions) {
  setup('recordTools', options);

  const { collections, approval } = options;
  const writes = approval === undefined ? { collections } : { collections, approval };

  return [
    describeCollection({ collections }),
    findRecords({ collections }),
    getRecord({ collections }),
    openRecord({ collections }),
    countRecords({ collections }),
    aggregateRecords({ collections }),
    createRecord(writes),
    updateRecords(writes),
    deleteRecords(writes),
  ] as const;
}

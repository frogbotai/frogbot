import type {
  JobsConfig as PayloadJobsConfig,
  WorkflowConfig as PayloadWorkflowConfig,
} from 'payload';
import { flattenTopLevelFields as flattenPayloadFields } from 'payload/shared';

import type { COLLECTION_MARKERS, CollectionConfig } from '../collections/config/types.js';
import type { FrogBotConfig } from '../config/types.js';
import type { Field, TabAsField } from '../fields/config/types.js';
import type { JobsCollectionConfig, JobsConfig, WorkflowConfig } from '../jobs/types.js';
import type { Plugin } from '../plugin.js';
import type { PayloadCollectionConfig, PayloadConfig, PayloadField } from '../types/payload.js';
import type { Check, Extends, Mutual } from './check.js';

type PayloadPlugin = NonNullable<PayloadConfig['plugins']>[number];

type ReshapedConfigKeys =
  | 'admin'
  | 'baseAccess'
  | 'blocks'
  | 'cli'
  | 'collections'
  | 'db'
  | 'email'
  | 'endpoints'
  | 'hooks'
  | 'jobs'
  | 'llmInstructions'
  | 'localization'
  | 'onInit'
  | 'plugins'
  | 'queryPresets'
  | 'storage';

type ReshapedCollectionKeys =
  'access' | 'admin' | 'auth' | 'endpoints' | 'fields' | 'hooks' | 'select' | 'upload';

type ReshapedJobsKeys =
  'access' | 'jobsCollectionOverrides' | 'processingOrder' | 'tasks' | 'workflows';

type ReshapedFieldKeys =
  | 'access'
  | 'blocks'
  | 'fields'
  | 'filterOptions'
  | 'hooks'
  | 'jsonSchema'
  | 'slugify'
  | 'tabs'
  | 'validate';

type FlattenedPayloadField = ReturnType<typeof flattenPayloadFields<PayloadField>>[number];

type Shared<TFrogBot, TPayload, TReshaped> = Mutual<
  Pick<TFrogBot, Exclude<Extract<keyof TFrogBot, keyof TPayload>, TReshaped>>,
  Pick<TPayload, Exclude<Extract<keyof TFrogBot, keyof TPayload>, TReshaped>>
>;

export type _ConfigChecks = [
  Check<Shared<FrogBotConfig, PayloadConfig, ReshapedConfigKeys>>,
  Check<Shared<CollectionConfig, PayloadCollectionConfig, ReshapedCollectionKeys>>,
  Check<Shared<JobsConfig, NonNullable<PayloadConfig['jobs']>, ReshapedJobsKeys>>,
  Check<Mutual<Exclude<Field['type'], 'vector'>, PayloadField['type']>>,
  Check<
    {
      [T in PayloadField['type']]: Shared<
        Extract<Field, { type: T }>,
        Extract<PayloadField, { type: T }>,
        ReshapedFieldKeys
      >;
    }[PayloadField['type']]
  >,
  Check<Extends<FlattenedPayloadField['type'], Field['type'] | TabAsField['type']>>,
];

export function toPayloadConfig(config: FrogBotConfig): PayloadConfig {
  return config as unknown as PayloadConfig;
}

export function toPayloadJobs(jobs: JobsConfig): PayloadJobsConfig {
  return jobs as unknown as PayloadJobsConfig;
}

/** A FrogBot workflow as Payload's. `wrapJobs` wraps its request-taking functions. */
export function toPayloadWorkflow(workflow: WorkflowConfig): PayloadWorkflowConfig {
  return workflow as unknown as PayloadWorkflowConfig;
}

export function fromPayloadJobsCollection(
  collection: PayloadCollectionConfig,
): JobsCollectionConfig {
  return collection as unknown as JobsCollectionConfig;
}

export function toPayloadJobsCollection(collection: JobsCollectionConfig): PayloadCollectionConfig {
  return collection as unknown as PayloadCollectionConfig;
}

export function fromPayloadJobs(jobs: PayloadJobsConfig): JobsConfig {
  return jobs as unknown as JobsConfig;
}

export function fromPayloadConfig(config: PayloadConfig): FrogBotConfig {
  return config as unknown as FrogBotConfig;
}

type FrogBotCollectionKeys = (typeof COLLECTION_MARKERS)[number] | 'search';

export function toPayloadCollectionConfig(
  collection: Omit<CollectionConfig, FrogBotCollectionKeys>,
): PayloadCollectionConfig {
  return collection as unknown as PayloadCollectionConfig;
}

/** Vector fields stay `type: 'vector'` until sanitization lowers them to JSON fields. */
export function toPayloadFields(fields: readonly Field[]): PayloadField[] {
  return fields as unknown as PayloadField[];
}

export function fromPayloadFields(fields: readonly PayloadField[]): Field[] {
  return fields as unknown as Field[];
}

export function toPayloadField<TField extends Field>(
  field: TField,
): Extract<PayloadField, { type: TField['type'] }> {
  return field as unknown as Extract<PayloadField, { type: TField['type'] }>;
}

export function fromPayloadField(field: PayloadField): Field {
  return field as unknown as Field;
}

/**
 * Payload's `flattenTopLevelFields` for FrogBot fields; named tabs come back as `type: 'tab'`.
 * `keepPresentationalFields` keeps `ui` fields, which store nothing but can be list columns.
 */
export function flattenTopLevelFields(
  fields: readonly Field[],
  options?: { keepPresentationalFields?: boolean },
): Array<Field | TabAsField> {
  return flattenPayloadFields(toPayloadFields(fields), options) as unknown as Array<
    Field | TabAsField
  >;
}

export function wrapPayloadPlugin(plugin: PayloadPlugin): Plugin {
  return (config) => {
    const result = plugin(toPayloadConfig(config));

    return result instanceof Promise ? result.then(fromPayloadConfig) : fromPayloadConfig(result);
  };
}

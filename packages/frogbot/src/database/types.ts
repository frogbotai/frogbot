import type {
  CreateVersionArgs,
  Field as PayloadField,
  FindArgs,
  FindOneArgs,
  FindVersionsArgs,
  JSONField as PayloadJSONField,
  JsonObject,
  PaginatedDocs,
  Payload,
  PayloadRequest,
  QueryDraftsArgs,
  TypeWithID,
  TypeWithVersion,
  UpdateVersionArgs,
  Where,
} from 'payload';

import type {
  AggregateGroupDescriptor,
  AggregateSortDescriptor,
  AggregateValueDescriptor,
} from '../aggregate/types.js';
import type { FrogBotSanitizedConfig } from '../config/sanitized.js';
import type {
  SearchCollection,
  SearchHitComponents,
  SearchIndexDescriptor,
  SearchMode,
  SearchQuery,
  SearchRanking,
} from '../search/types.js';
import type { FrogBotRequest } from '../types/request.js';

export type SearchCapability =
  | 'supported'
  | { unsupported: 'engine-gap' | 'not-implemented' | 'missing-prerequisite'; detail: string };

export type SearchCapabilitiesArgs = {
  collection: string;
  db: Payload['db'];
  index: SearchIndexDescriptor;
};

export type SearchCapabilities = (
  args: SearchCapabilitiesArgs,
) => Record<SearchMode, SearchCapability>;

export type BuildSearchSchemaArgs = {
  collections: SearchCollection[];
  db: Payload['db'];
};

export type BuildSearchSchema = (args: BuildSearchSchemaArgs) => void;

export type SearchReadinessArgs = {
  collection: string;
  db: Payload['db'];
  draft: boolean;
  index: SearchIndexDescriptor;
  mode: SearchMode;
};

export type SearchReadiness = (args: SearchReadinessArgs) => Promise<void> | void;

export type AdapterSearchArgs = {
  candidates?: number;
  collection: string;
  db: Payload['db'];
  draft: boolean;
  fallbackLocale: PayloadRequest['fallbackLocale'];
  index: SearchIndexDescriptor;
  limit: number;
  locale: string | null | undefined;
  mode: SearchMode;
  query: SearchQuery;
  req: PayloadRequest;
  where: Where;
};

export type AdapterSearchRow = {
  components?: SearchHitComponents;
  id: number | string;
  score: number;
};

export type AdapterSearchResult = {
  ranking: SearchRanking;
  rows: AdapterSearchRow[];
};

export type AdapterSearch = (args: AdapterSearchArgs) => Promise<AdapterSearchResult>;

export type SearchAdapter = {
  buildSchema?: BuildSearchSchema;
  capabilities: SearchCapabilities;
  readiness?: SearchReadiness;
  search: AdapterSearch;
};

/**
 * One aggregate query. `where` already holds every access, trash and draft rule; the adapter only
 * translates it. Each document counts once per group, whatever joins the paths need.
 */
export type AdapterAggregateArgs = {
  collection: string;
  db: Payload['db'];
  groupBy: AggregateGroupDescriptor[];
  values: AggregateValueDescriptor[];
  sort: AggregateSortDescriptor[];
  /** Groups per page; `undefined` returns every group. */
  limit?: number;
  page: number;
  locale: string | null | undefined;
  req: PayloadRequest;
  where: Where;
  /**
   * Reads the collection's versions instead of its documents. The paths and `where` already address
   * them (`version.<path>`, `parent`, `latest`).
   */
  versions?: boolean;
};

/** One group: its keys in `groupBy` order and its totals in `values` order, as the database returns them. */
export type AdapterAggregateRow = {
  group: unknown[];
  values: unknown[];
};

export type AdapterAggregateResult = {
  rows: AdapterAggregateRow[];
  /** The number of groups across every page. */
  totalDocs: number;
};

export type AdapterAggregate = (args: AdapterAggregateArgs) => Promise<AdapterAggregateResult>;

export type AggregateAdapter = {
  aggregate: AdapterAggregate;
};

export type MapVectorFieldArgs = {
  block?: string;
  collection?: string;
  dimensions: number;
  field: PayloadJSONField;
  path: string;
};

export type MapVectorField = (args: MapVectorFieldArgs) => PayloadField;

export type DatabaseSnapshotRow = Record<string, unknown>;

/** An open connection to a database copy that nothing else uses. */
export type DatabaseSnapshot = {
  /** The absolute path of the database file the copy was taken from. */
  source: string;
  all: (sql: string) => Promise<DatabaseSnapshotRow[]>;
  run: (sql: string) => Promise<void>;
  close: () => Promise<void>;
};

export type DatabaseSnapshotArgs = {
  /** Where relative database paths resolve, as the app's own process would. */
  cwd: string;
  /** A path that doesn't exist yet. */
  to: string;
};

/** Copies the database to `to` without waiting on its writers. `undefined` when there is no database yet. */
export type SnapshotDatabase = (
  args: DatabaseSnapshotArgs,
) => Promise<DatabaseSnapshot | undefined>;

/** What a schema sync applied (`applied`), the removed tables and columns it kept (`kept`), and why it refused. */
export type SchemaSyncResult =
  | { ok: true; applied: string[]; kept: string[] }
  | { ok: false; error: string; applied: string[]; kept: string[] };

/**
 * Brings the database's schema up to the config's without deleting data: adds tables, columns and indexes,
 * keeps removed ones, and applies nothing that would drop a table, a column or rows.
 */
export type SyncSchema = (args: { config: FrogBotSanitizedConfig }) => Promise<SchemaSyncResult>;

export type DatabaseAdapter = {
  init: (args: { payload: Payload }) => unknown;
  defaultIDType: 'number' | 'text';
  name?: string;
  allowIDOnCreate?: boolean;
  aggregate?: AggregateAdapter;
  mapVectorField?: MapVectorField;
  search?: SearchAdapter;
  snapshot?: SnapshotDatabase;
  /** The connection URL, credentials included; `frogbot users create` names the database from it without them. */
  url?: string;
  /** An embedded replica's remote, which its writes reach; `frogbot users create` treats it as not local. */
  syncUrl?: string;
  /** Set when the adapter syncs its own schema; `frogbot up` runs it before each new server. */
  syncSchema?: SyncSchema;
  /** The adapter's `prodMigrations`, or `null` without them; `frogbot deploy` checks they're wired. */
  prodMigrations?: readonly unknown[] | null;
};

type PayloadDatabase = Payload['db'];

type WithFrogBotRequest<A> = A extends { req?: unknown }
  ? Omit<A, 'req'> & { req?: FrogBotRequest | A['req'] }
  : A;

type WithFrogBotRequestMethod<F> = F extends (args: infer A) => infer R
  ? (args: WithFrogBotRequest<A>) => R
  : F;

type RefusedMethod =
  | 'countGlobalVersions'
  | 'createGlobal'
  | 'createGlobalVersion'
  | 'createMigration'
  | 'findGlobal'
  | 'findGlobalVersions'
  | 'payload'
  | 'updateGlobal'
  | 'updateGlobalVersion';

type RequestMethod =
  | 'batchProcessing'
  | 'copy'
  | 'count'
  | 'countVersions'
  | 'create'
  | 'deleteMany'
  | 'deleteOne'
  | 'deleteVersions'
  | 'findDistinct'
  | 'updateJobs'
  | 'updateMany'
  | 'updateOne'
  | 'upsert';

type GenericRequestMethod =
  | 'createVersion'
  | 'find'
  | 'findDocumentLocks'
  | 'findOne'
  | 'findVersions'
  | 'queryDrafts'
  | 'updateVersion';

/**
 * The database adapter as `frogbot.db`: direct reads and writes that skip hooks, access and
 * validation. The collection methods take a `FrogBotRequest` as `req`, so a write joins the
 * request's transaction. Globals and migrations aren't on it: FrogBot has no globals, and
 * `frogbot migrate` creates migrations.
 *
 * @example
 * await req.frogbot.db.updateOne({ collection: 'posts', id, data: { views }, req });
 */
export type Database = Omit<
  PayloadDatabase,
  GenericRequestMethod | RefusedMethod | RequestMethod
> & {
  [K in RequestMethod]: WithFrogBotRequestMethod<PayloadDatabase[K]>;
} & {
  createVersion: <T extends JsonObject = JsonObject>(
    args: WithFrogBotRequest<CreateVersionArgs<T>>,
  ) => Promise<TypeWithVersion<T>>;
  find: <T = TypeWithID>(args: WithFrogBotRequest<FindArgs>) => Promise<PaginatedDocs<T>>;
  findDocumentLocks?: <T = TypeWithID>(
    args: WithFrogBotRequest<FindArgs>,
  ) => Promise<PaginatedDocs<T>>;
  findOne: <T extends TypeWithID>(args: WithFrogBotRequest<FindOneArgs>) => Promise<T | null>;
  findVersions: <T = JsonObject>(
    args: WithFrogBotRequest<FindVersionsArgs>,
  ) => Promise<PaginatedDocs<TypeWithVersion<T>>>;
  queryDrafts: <T = TypeWithID>(
    args: WithFrogBotRequest<QueryDraftsArgs>,
  ) => Promise<PaginatedDocs<T>>;
  updateVersion: <T extends JsonObject = JsonObject>(
    args: WithFrogBotRequest<UpdateVersionArgs<T>>,
  ) => Promise<TypeWithVersion<T>>;
};

import type {
  AccessArgs as PayloadAccessArgs,
  Auth as PayloadAuth,
  CollectionAfterChangeHook as PayloadCollectionAfterChangeHook,
  CollectionAfterDeleteHook as PayloadCollectionAfterDeleteHook,
  CollectionAfterErrorHook as PayloadCollectionAfterErrorHook,
  CollectionAfterForgotPasswordHook as PayloadCollectionAfterForgotPasswordHook,
  CollectionAfterLoginHook as PayloadCollectionAfterLoginHook,
  CollectionAfterLogoutHook as PayloadCollectionAfterLogoutHook,
  CollectionAfterMeHook as PayloadCollectionAfterMeHook,
  CollectionAfterOperationHook as PayloadCollectionAfterOperationHook,
  CollectionAfterReadHook as PayloadCollectionAfterReadHook,
  CollectionAfterRefreshHook as PayloadCollectionAfterRefreshHook,
  CollectionBeforeChangeHook as PayloadCollectionBeforeChangeHook,
  CollectionBeforeDeleteHook as PayloadCollectionBeforeDeleteHook,
  CollectionBeforeLoginHook as PayloadCollectionBeforeLoginHook,
  CollectionBeforeOperationHook as PayloadCollectionBeforeOperationHook,
  CollectionBeforeReadHook as PayloadCollectionBeforeReadHook,
  CollectionBeforeValidateHook as PayloadCollectionBeforeValidateHook,
  CollectionMeHook as PayloadCollectionMeHook,
  CollectionRefreshHook as PayloadCollectionRefreshHook,
  CollectionSlug as PayloadCollectionSlug,
  Document as PayloadDocument,
  FieldAccessArgs as PayloadFieldAccessArgs,
  SanitizedCollectionConfig as PayloadSanitizedCollectionConfig,
  TypeWithID,
} from 'payload';

import type { AdminIcon, FrogBotComponent } from '../../admin/types.js';
import type { CollectionView, DocumentTabConfig } from '../../admin/views/types.js';
import type { AuthConfig, AuthEmail } from '../../auth/types.js';
import type { GeneratePreviewURL, LivePreviewConfig } from '../../config/types.js';
import type { Endpoint } from '../../endpoints/types.js';
import type { Field, FlattenedField } from '../../fields/config/types.js';
import type { SignInClaims } from '../../pieces/types.js';
import type { SearchIndexConfig, SearchIndexDescriptors } from '../../search/types.js';
import type { CollectionSlug, TypedCollection } from '../../types/generated.js';
import type { PayloadCollectionConfig, SelectType, Sort, Where } from '../../types/payload.js';
import type { FrogBotArgs, FrogBotRequest } from '../../types/request.js';
import type { SanitizedUploadConfig, UploadConfig } from '../../uploads/types.js';

type Overridden =
  'auth' | 'hooks' | 'access' | 'endpoints' | 'fields' | 'admin' | 'select' | 'upload';

type PayloadSelectFn = NonNullable<PayloadCollectionConfig['select']>;

type PayloadAdmin = NonNullable<PayloadCollectionConfig['admin']>;

type PayloadFormatDocURL = NonNullable<PayloadAdmin['formatDocURL']>;

type PayloadComponents = NonNullable<PayloadAdmin['components']>;

type PayloadEditViews = NonNullable<NonNullable<PayloadComponents['views']>['edit']>;

type CollectionDocumentView<TView> = TView extends object
  ? { [K in keyof TView]: K extends 'tab' ? DocumentTabConfig : TView[K] }
  : TView;

type CollectionEditViews<TViews = PayloadEditViews> = TViews extends unknown
  ? { [K in keyof TViews]: CollectionDocumentView<TViews[K]> }
  : never;

export type CollectionAdminComponents = Omit<
  PayloadComponents,
  | 'afterList'
  | 'afterListTable'
  | 'beforeList'
  | 'beforeListTable'
  | 'edit'
  | 'Icon'
  | 'listMenuItems'
  | 'views'
> & {
  /** Replaces Payload's Create New in the list controls and the list view's empty state. */
  CreateButton?: FrogBotComponent;
  edit?: NonNullable<PayloadComponents['edit']> & { views?: CollectionEditViews };
  /** Components in the record side panel. Each gets `PanelComponentProps`. */
  panel?: RecordPanelComponents;
};

/**
 * Props every record panel component gets. Client components get them as props; server
 * components also get Payload's edit-view server props (`payload`, `req`, `permissions`, `doc`),
 * and their client children read `close` and `expand` from `useRecordPanel()`.
 */
export type PanelComponentProps = {
  /** Closes the panel. */
  close: () => void;
  collectionSlug: string;
  /** Opens the record's full edit page. */
  expand: () => void;
  id: number | string;
};

/** The record side panel's component slots, in `admin.components.panel`. */
export type RecordPanelComponents = {
  /**
   * Items in the header's ••• menu, after Create new, such as `SidePanelMenuItem`s. The visible
   * primary action beside the save status is `admin.components.edit.PublishButton`.
   */
  actions?: FrogBotComponent[];
  /** After the last field. */
  afterFields?: FrogBotComponent[];
  /** Before the property list, under the title when the body shows one. */
  beforeFields?: FrogBotComponent[];
  /** Replaces the whole panel. */
  Component?: FrogBotComponent;
  /** Pinned under the scrolling body, inside the form: for example a comment box. */
  footer?: FrogBotComponent[];
  /** Replaces only the header. */
  Header?: FrogBotComponent;
};

/** The record side panel's settings, in `admin.panel`. */
export type RecordPanelConfig = {
  /**
   * Fields the panel leaves out, rows and sections alike, such as internal ones; the full edit
   * page still shows them. Every other short field shows as a property row after `properties`.
   * Names or dot paths. Keep required fields visible, or the panel can't create records.
   * @default []
   * @example ['internalNotes']
   */
  hidden?: string[];
  /**
   * Fields pinned first in the property rows under the title, in order. Names or dot paths of
   * top-level, group or tab fields. The other short fields follow as rows, and long fields appear
   * below as sections, in config order.
   * @default the sidebar fields (`admin.position: 'sidebar'`), in config order
   */
  properties?: string[];
  /**
   * Starting width in px. People drag between 400 and 960; their width is saved per user.
   * @default 560
   */
  width?: number;
};

export type CollectionAdminConfig = Omit<
  PayloadAdmin,
  | 'baseFilter'
  | 'baseListFilter'
  | 'components'
  | 'defaultColumns'
  | 'defaultDocumentLayout'
  | 'defaultSort'
  | 'disableCopyToLocale'
  | 'enableRichTextLink'
  | 'enableRichTextRelationship'
  | 'formatDocURL'
  | 'group'
  | 'listSearchableFields'
  | 'livePreview'
  | 'pagination'
  | 'preview'
> & {
  components?: CollectionAdminComponents;
  formatDocURL?: (
    args: FrogBotArgs<Parameters<PayloadFormatDocURL>[0]>,
  ) => ReturnType<PayloadFormatDocURL>;
  group?: PayloadAdmin['group'] | null;
  icon?: AdminIcon;
  livePreview?: LivePreviewConfig;
  /**
   * The record side panel. On by default for every collection: clicking a row, card or event
   * opens the record in a panel beside the view, at `?record=<id>`.
   * - `false`: no panel. Rows, cards and events open the full edit page, and `?record=<id>`
   *   redirects to it.
   * - object: settings, all optional.
   */
  panel?: false | RecordPanelConfig;
  preview?: GeneratePreviewURL;
  /**
   * Moves the collection into Settings: it gets its own Settings sidebar item, its pages show the
   * Settings sidebar, and it leaves the main sidebar and the dashboard. Ignored when the app
   * replaces `admin.components.views.settings`.
   */
  settings?: boolean;
  /**
   * Name of a checkbox field that means "this record is done".
   * Top-level checkbox field, or a dot path into a group.
   * The config check fails at startup if it's missing or isn't a checkbox.
   * Not set (default): the collection has no done state.
   */
  useAsDone?: string;
  views?: CollectionView[];
};

export type CollectionConfig = Omit<PayloadCollectionConfig, Overridden> & {
  admin?: CollectionAdminConfig;
  /** Per-collection auth. `true` enables FrogBot defaults; object overrides. */
  auth?: boolean | AuthConfig;

  /** Collection hooks. `req` is `FrogBotRequest` with `req.frogbot`. */
  hooks?: CollectionHooks;

  /** Collection-level access control. `req` is `FrogBotRequest`. */
  access?: CollectionAccess;

  /** Custom REST endpoints for this collection. */
  endpoints?: Endpoint[];

  /** Field definitions with frogbot's hook/access types. */
  fields: Field[];

  /** Replaces the caller's `select` before a read or write. `req` is `FrogBotRequest`. */
  select?: (args: FrogBotArgs<Parameters<PayloadSelectFn>[0]>) => ReturnType<PayloadSelectFn>;

  upload?: boolean | UploadConfig;

  search?: Record<string, SearchIndexConfig>;

  /** Marks this collection as the chat collection. FrogBot merges
   *  its base chat fields in; the slug stays yours. At most one. */
  chat?: boolean;

  /** Marks this collection as the chat message collection. FrogBot merges
   *  its base message fields in; the slug stays yours. At most one. */
  message?: boolean;

  /** Marks this collection as the files collection. FrogBot merges its base
   *  upload configuration in; the slug stays yours. At most one. */
  file?: boolean;

  /** Marks this collection as the AI usage-log collection. FrogBot merges its
   *  base usage-tracking fields in; the slug stays yours. At most one. */
  usageLog?: boolean;
};

/** Collection markers. Sanitization strips these before Payload. */
export const COLLECTION_MARKERS = ['chat', 'message', 'file', 'usageLog'] as const;

export type CollectionMarker = (typeof COLLECTION_MARKERS)[number];

/** A collection's `auth` after startup, with FrogBot's email templates. */
export type SanitizedAuthConfig = Omit<
  PayloadAuth,
  'forgotPassword' | 'refreshTokens' | 'strategies' | 'useAPIKey' | 'verify'
> & {
  forgotPassword: Omit<
    PayloadAuth['forgotPassword'],
    'generateEmailHTML' | 'generateEmailSubject'
  > &
    AuthEmail;
  verify: boolean | AuthEmail;
};

/** The `admin` options a collection keeps after startup. */
export type SanitizedCollectionAdminConfig = Pick<
  CollectionAdminConfig,
  'custom' | 'description' | 'formatDocURL' | 'group' | 'hidden' | 'preview'
> & {
  /** The field that names a record; `id` when the config sets none. */
  useAsTitle: string;
};

type PayloadSanitizedHookName = keyof PayloadSanitizedCollectionConfig['hooks'];

/**
 * A collection's config after startup, as `req.frogbot.collections[slug].config`: what the app
 * and plugins wrote, with defaults filled in and `flattenedFields` added. Every function in it
 * takes a `FrogBotRequest`. Read it; don't change it.
 *
 * @example
 * const { flattenedFields, versions, upload } = req.frogbot.collections.pages.config;
 */
export type SanitizedCollectionConfig = Omit<
  PayloadSanitizedCollectionConfig,
  | 'access'
  | 'admin'
  | 'auth'
  | 'endpoints'
  | 'fields'
  | 'flattenedFields'
  | 'hooks'
  | 'joins'
  | 'polymorphicJoins'
  | 'select'
  | 'upload'
> & {
  access: Pick<CollectionAccess, 'admin'> &
    Required<
      Pick<
        CollectionAccess,
        'create' | 'delete' | 'read' | 'readVersions' | 'unlock' | 'update' | 'validate'
      >
    >;
  admin: SanitizedCollectionAdminConfig;
  /** `false` when the collection has no auth. */
  auth: SanitizedAuthConfig | false;
  endpoints: Endpoint[] | false;
  fields: Field[];
  /**
   * The fields as the database stores them: `row`, `collapsible`, unnamed groups and unnamed
   * tabs unwrapped, `ui` fields left out. Nested fields carry their own `flattenedFields`.
   */
  flattenedFields: FlattenedField[];
  hooks: Required<Pick<CollectionHooks, Extract<keyof CollectionHooks, PayloadSanitizedHookName>>>;
  select?: CollectionConfig['select'];
  /** `false` when the collection isn't an upload collection. */
  upload: SanitizedUploadConfig | false;
};

/**
 * Runtime view of a registered collection. Parallel to `CollectionConfig`
 * (authoring input) vs `Collection` (post-boot reality on the running
 * FrogBot instance). Surfaced via `FrogBotInstance.collections`.
 *
 * Mirrors Payload's `Collection`/`CollectionConfig` split: `config` is the
 * sanitized config, typed with FrogBot's request.
 */
export type Collection = {
  /** Collection slug. Also the key in `FrogBotInstance.collections`. */
  slug: string;
  /** The collection's config after startup: fields, flattened fields, versions, upload, access, labels. */
  config: SanitizedCollectionConfig;
  /** True if this collection was authored with auth enabled. */
  auth: boolean;
  /** The field that names a record, from `admin.useAsTitle`; `id` when unset. */
  useAsTitle: string;
  search?: SearchIndexDescriptors;
};

export type AccessResult = boolean | Where;

export type AccessArgs<TData = PayloadDocument> = FrogBotArgs<PayloadAccessArgs<TData>>;

export type Access<TData = PayloadDocument> = (
  args: AccessArgs<TData>,
) => AccessResult | Promise<AccessResult>;

type PayloadCollectionAccess = NonNullable<PayloadCollectionConfig['access']>;

type PayloadAdminAccess = NonNullable<PayloadCollectionAccess['admin']>;

export type CollectionAccess = {
  [K in keyof PayloadCollectionAccess]?: K extends 'admin'
    ? (args: FrogBotArgs<Parameters<PayloadAdminAccess>[0]>) => ReturnType<PayloadAdminAccess>
    : Access;
};

export type FieldAccessArgs<
  TData extends TypeWithID = PayloadDocument,
  TSiblingData = PayloadDocument,
> = Omit<FrogBotArgs<PayloadFieldAccessArgs<TData, TSiblingData>>, 'collection' | 'global'> & {
  /** The collection the field is in. Unset when a plugin runs the rule itself, outside an operation. */
  collection?: SanitizedCollectionConfig;
};

export type FieldAccess<
  TData extends TypeWithID = PayloadDocument,
  TSiblingData = PayloadDocument,
> = (args: FieldAccessArgs<TData, TSiblingData>) => boolean | Promise<boolean>;

type SwapReq<T> = T extends unknown
  ? 'req' extends keyof T
    ? undefined extends T['req']
      ? Omit<T, 'req'> & { req?: FrogBotRequest }
      : FrogBotArgs<T>
    : T
  : never;

type SwapOperationArgs<T> = T extends { args: infer A }
  ? Omit<SwapReq<T>, 'args'> & { args: SwapReq<A> }
  : never;

export type CollectionBeforeOperationHook<TSlug extends PayloadCollectionSlug = string> = (
  args: SwapOperationArgs<Parameters<PayloadCollectionBeforeOperationHook<TSlug>>[0]>,
) =>
  | SwapReq<Exclude<Awaited<ReturnType<PayloadCollectionBeforeOperationHook<TSlug>>>, void>>
  | void
  | Promise<SwapReq<
      Exclude<Awaited<ReturnType<PayloadCollectionBeforeOperationHook<TSlug>>>, void>
    > | void>;

export type CollectionBeforeValidateHook<T extends TypeWithID = PayloadDocument> = (
  args: FrogBotArgs<Parameters<PayloadCollectionBeforeValidateHook<T>>[0]>,
) => ReturnType<PayloadCollectionBeforeValidateHook<T>>;

export type CollectionBeforeChangeHook<T extends TypeWithID = PayloadDocument> = (
  args: FrogBotArgs<Parameters<PayloadCollectionBeforeChangeHook<T>>[0]>,
) => ReturnType<PayloadCollectionBeforeChangeHook<T>>;

export type CollectionAfterChangeHook<T extends TypeWithID = PayloadDocument> = (
  args: FrogBotArgs<Parameters<PayloadCollectionAfterChangeHook<T>>[0]>,
) => ReturnType<PayloadCollectionAfterChangeHook<T>>;

export type CollectionBeforeReadHook<T extends TypeWithID = PayloadDocument> = (
  args: FrogBotArgs<Parameters<PayloadCollectionBeforeReadHook<T>>[0]>,
) => ReturnType<PayloadCollectionBeforeReadHook<T>>;

export type CollectionAfterReadHook<T extends TypeWithID = PayloadDocument> = (
  args: FrogBotArgs<Parameters<PayloadCollectionAfterReadHook<T>>[0]>,
) => ReturnType<PayloadCollectionAfterReadHook<T>>;

export type CollectionBeforeDeleteHook = (
  args: FrogBotArgs<Parameters<PayloadCollectionBeforeDeleteHook>[0]>,
) => ReturnType<PayloadCollectionBeforeDeleteHook>;

export type CollectionAfterDeleteHook<T extends TypeWithID = PayloadDocument> = (
  args: FrogBotArgs<Parameters<PayloadCollectionAfterDeleteHook<T>>[0]>,
) => ReturnType<PayloadCollectionAfterDeleteHook<T>>;

export type CollectionAfterOperationHook<TSlug extends PayloadCollectionSlug = string> = (
  args: SwapOperationArgs<Parameters<PayloadCollectionAfterOperationHook<TSlug>>[0]>,
) => ReturnType<PayloadCollectionAfterOperationHook<TSlug>>;

export type CollectionBeforeLoginHook<T extends TypeWithID = PayloadDocument> = (
  args: FrogBotArgs<Parameters<PayloadCollectionBeforeLoginHook<T>>[0]>,
) => ReturnType<PayloadCollectionBeforeLoginHook<T>>;

/** A sign-in method's callback, after it found or created the user and before any session exists. Return a `Response` to answer the callback instead, with no session written; resume later with `finishSignIn`. Return nothing to let sign-in finish. */
export type CollectionBeforeSignInHook<T extends TypeWithID = PayloadDocument> = (args: {
  collection: Parameters<CollectionBeforeLoginHook<T>>[0]['collection'];
  context: FrogBotRequest['context'];
  req: FrogBotRequest;
  /** The user signing in, read with `overrideAccess`. */
  user: T;
  /** The sign-in method's slug. */
  method: string;
  /** The validated same-origin path sign-in continues to. */
  returnTo: string;
  /** The provider claims the method was asked for, such as `groups`; `{}` when it asked for none. */
  claims: SignInClaims;
}) => Response | void | Promise<Response | void>;

export type CollectionAfterLoginHook<T extends TypeWithID = PayloadDocument> = (
  args: FrogBotArgs<Parameters<PayloadCollectionAfterLoginHook<T>>[0]>,
) => ReturnType<PayloadCollectionAfterLoginHook<T>>;

export type CollectionAfterLogoutHook<T extends TypeWithID = PayloadDocument> = (
  args: FrogBotArgs<Parameters<PayloadCollectionAfterLogoutHook<T>>[0]>,
) => ReturnType<PayloadCollectionAfterLogoutHook<T>>;

export type CollectionAfterMeHook<T extends TypeWithID = PayloadDocument> = (
  args: FrogBotArgs<Parameters<PayloadCollectionAfterMeHook<T>>[0]>,
) => ReturnType<PayloadCollectionAfterMeHook<T>>;

export type CollectionRefreshHook<T extends TypeWithID = PayloadDocument> = (
  args: SwapOperationArgs<Parameters<PayloadCollectionRefreshHook<T>>[0]>,
) => ReturnType<PayloadCollectionRefreshHook<T>>;

export type CollectionMeHook<T extends TypeWithID = PayloadDocument> = (
  args: SwapOperationArgs<Parameters<PayloadCollectionMeHook<T>>[0]>,
) => ReturnType<PayloadCollectionMeHook<T>>;

export type CollectionAfterRefreshHook<T extends TypeWithID = PayloadDocument> = (
  args: FrogBotArgs<Parameters<PayloadCollectionAfterRefreshHook<T>>[0]>,
) => ReturnType<PayloadCollectionAfterRefreshHook<T>>;

export type CollectionAfterErrorHook = (
  args: FrogBotArgs<Parameters<PayloadCollectionAfterErrorHook>[0]>,
) => ReturnType<PayloadCollectionAfterErrorHook>;

export type CollectionAfterForgotPasswordHook = PayloadCollectionAfterForgotPasswordHook;

export type CollectionHooks<T extends TypeWithID = PayloadDocument> = {
  afterChange?: CollectionAfterChangeHook<T>[];
  afterDelete?: CollectionAfterDeleteHook<T>[];
  afterError?: CollectionAfterErrorHook[];
  afterForgotPassword?: CollectionAfterForgotPasswordHook[];
  afterLogin?: CollectionAfterLoginHook<T>[];
  afterLogout?: CollectionAfterLogoutHook<T>[];
  afterMe?: CollectionAfterMeHook<T>[];
  afterOperation?: CollectionAfterOperationHook[];
  afterRead?: CollectionAfterReadHook<T>[];
  afterRefresh?: CollectionAfterRefreshHook<T>[];
  beforeChange?: CollectionBeforeChangeHook<T>[];
  beforeDelete?: CollectionBeforeDeleteHook[];
  beforeLogin?: CollectionBeforeLoginHook<T>[];
  beforeOperation?: CollectionBeforeOperationHook[];
  beforeRead?: CollectionBeforeReadHook<T>[];
  /** Runs in order in every sign-in method's callback; the first `Response` returned ends it. */
  beforeSignIn?: CollectionBeforeSignInHook<T>[];
  beforeValidate?: CollectionBeforeValidateHook<T>[];
  me?: CollectionMeHook<T>[];
  refresh?: CollectionRefreshHook<T>[];
};

/** Identifier accepted by ID-keyed operations. Mongo collections key by
 *  string; SQL collections key by number; Payload accepts both. */
export type DocID = string | number;

type CommonArgs = {
  context?: Record<string, unknown>;
  depth?: number;
  disableErrors?: boolean;
  fallbackLocale?: string;
  locale?: string;
  overrideAccess?: boolean;
  populate?: Record<string, unknown>;
  req?: FrogBotRequest;
  select?: SelectType;
  showHiddenFields?: boolean;
  user?: unknown;
};

type WriteArgs = CommonArgs & {
  disableTransaction?: boolean;
};

type LockedWriteArgs = WriteArgs & {
  overrideLock?: boolean;
};

type UploadArgs = {
  filePath?: string;
  overwriteExistingFiles?: boolean;
};

/** Reach trashed documents too. Has no effect unless the collection sets `trash: true`. */
export type TrashArgs = {
  /** Include trashed (soft-deleted) documents. Combine with a `deletedAt` filter in `where` to act on trashed documents only. @default false */
  trash?: boolean;
};

type LocalePublishArgs = {
  publishAllLocales?: boolean;
  unpublishAllLocales?: boolean;
};

export type JoinQuery =
  | false
  | Record<
      string,
      | {
          count?: boolean;
          limit?: number;
          page?: number;
          sort?: string;
          where?: Where;
        }
      | false
    >;

export type FindArgs<TSlug extends CollectionSlug> = CommonArgs &
  TrashArgs & {
    collection: TSlug;
    where?: Where;
    sort?: Sort;
    limit?: number;
    page?: number;
    pagination?: boolean;
    draft?: boolean;
    joins?: JoinQuery;
  };

export type FindByIDArgs<TSlug extends CollectionSlug> = CommonArgs &
  TrashArgs & {
    collection: TSlug;
    id: DocID;
    disableErrors?: boolean;
    draft?: boolean;
    joins?: JoinQuery;
  };

export type CreateArgs<TSlug extends CollectionSlug> = WriteArgs &
  UploadArgs & {
    collection: TSlug;
    data: Partial<TypedCollection<TSlug>>;
    disableVerificationEmail?: boolean;
    draft?: boolean;
    /** Copy this document's data, and its file in an upload collection, into the new document. `data` overrides copied fields. */
    duplicateFromID?: DocID;
    file?: {
      data: Buffer;
      mimetype: string;
      name: string;
      size: number;
      tempFilePath?: string;
    };
  };

export type UpdateByIDArgs<TSlug extends CollectionSlug> = LockedWriteArgs &
  UploadArgs &
  LocalePublishArgs &
  TrashArgs & {
    collection: TSlug;
    id: DocID;
    data: Partial<TypedCollection<TSlug>>;
    autosave?: boolean;
    draft?: boolean;
    /**
     * Field paths and the values they must still hold. The update locks the document, compares them
     * (against the latest draft on a collection with drafts) and writes nothing, throwing
     * `doc.conflict`, when one differs.
     */
    ifUnchanged?: Partial<Record<FieldPath<TypedCollection<TSlug>>, unknown>>;
  };

/** Dotted paths to a document's fields, reaching into groups but not into arrays or relationships. */
export type FieldPath<T> = T extends object
  ? {
      [K in keyof T & string]-?: K | NestedPath<K, NonNullable<T[K]>>;
    }[keyof T & string]
  : never;

type NestedPath<K extends string, V> = V extends readonly unknown[] | Date
  ? never
  : V extends object
    ? `${K}.${FieldPath<V>}`
    : never;

export type UpdateManyArgs<TSlug extends CollectionSlug> = LockedWriteArgs &
  UploadArgs &
  LocalePublishArgs &
  TrashArgs & {
    collection: TSlug;
    where: Where;
    data: Partial<TypedCollection<TSlug>>;
    draft?: boolean;
    /** Guards one document by `id` only. */
    ifUnchanged?: never;
  };

export type UpdateArgs<TSlug extends CollectionSlug> =
  UpdateByIDArgs<TSlug> | UpdateManyArgs<TSlug>;

export type DeleteByIDArgs<TSlug extends CollectionSlug> = LockedWriteArgs &
  TrashArgs & {
    collection: TSlug;
    id: DocID;
  };

export type DeleteManyArgs<TSlug extends CollectionSlug> = LockedWriteArgs &
  TrashArgs & {
    collection: TSlug;
    where: Where;
  };

export type DeleteArgs<TSlug extends CollectionSlug> =
  DeleteByIDArgs<TSlug> | DeleteManyArgs<TSlug>;

export type CountArgs<TSlug extends CollectionSlug> = CommonArgs &
  TrashArgs & {
    collection: TSlug;
    where?: Where;
  };

export type PaginatedDocs<T> = {
  docs: T[];
  hasNextPage: boolean;
  hasPrevPage: boolean;
  limit: number;
  nextPage?: number | null | undefined;
  page?: number;
  pagingCounter: number;
  prevPage?: number | null | undefined;
  totalDocs: number;
  totalPages: number;
};

export type BulkResult<T> = {
  docs: T[];
  errors: { id: DocID; message: string }[];
};

/** Result of a single-ID update/delete vs a bulk where-keyed one. */
export type UpdateResult<TSlug extends CollectionSlug, TArgs> = TArgs extends {
  id: DocID;
}
  ? TypedCollection<TSlug>
  : BulkResult<TypedCollection<TSlug>>;

export type DeleteResult<TSlug extends CollectionSlug, TArgs> = TArgs extends {
  id: DocID;
}
  ? TypedCollection<TSlug>
  : BulkResult<TypedCollection<TSlug>>;

export type DuplicateArgs<TSlug extends CollectionSlug> = WriteArgs & {
  collection: TSlug;
  id: DocID;
};

export type FindDistinctArgs<TSlug extends CollectionSlug> = CommonArgs &
  TrashArgs & {
    collection: TSlug;
    field: string;
    where?: Where;
    sort?: Sort;
    limit?: number;
    page?: number;
    pagination?: boolean;
  };

export type PaginatedDistinctDocs<T extends Record<string, unknown>> = {
  values: T[];
  totalDocs: number;
  totalPages: number;
  page: number;
  limit: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
  nextPage?: number | null | undefined;
  prevPage?: number | null | undefined;
  pagingCounter: number;
};

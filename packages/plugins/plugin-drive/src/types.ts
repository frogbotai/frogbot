import type { CollectionOverrides, DocID, FrogBotRequest } from 'frogbot';

import type { DRIVE_KINDS, DRIVE_SORTS, DRIVE_VIEWS } from './constants.js';

/** What sharing allows: `view` reads, `edit` also renames, moves, shares and uploads new versions. */
export type DriveLevel = 'view' | 'edit';

/**
 * Who an item is shared with besides its owner. A folder's sharing reaches everything inside it,
 * however deep.
 */
export type DriveSharing = {
  /** People who can view it. */
  viewers: DocID[];
  /** People who can edit it. */
  editors: DocID[];
  /** General access for everyone signed in, or `null` for only the people above. */
  everyone: DriveLevel | null;
};

/** The kinds of item Drive holds. */
export type DriveItemKind = (typeof DRIVE_KINDS)[number];

/** A file, folder or artifact, as Drive's endpoints name one. */
export type DriveItem = { kind: DriveItemKind; id: DocID };

/** Decides whether the request's user may change an item's sharing. */
export type DriveCanShare = (args: {
  req: FrogBotRequest;
  item: DriveItem;
}) => boolean | Promise<boolean>;

/** Decides whether the request's user skips Drive's rule, such as an admin. */
export type DriveUserHasAccessToAll = (args: { req: FrogBotRequest }) => boolean | Promise<boolean>;

export type DrivePluginOptions = {
  /** Who may change an item's sharing. Defaults to anyone who can edit the item. */
  canShare?: DriveCanShare;
  /**
   * Whether the request's user skips Drive's rule on every file, folder and artifact: read, update
   * and delete for good. The collections' own `access` still applies. Unset, nobody does.
   */
  userHasAccessToAll?: DriveUserHasAccessToAll;
  /** `false` leaves out the Drive page, its sidebar link and the admin chat's Save to Drive. */
  admin?: false;
  /**
   * Hides the raw `file: true` collection from the admin sidebar when Drive's admin page is enabled,
   * so **Drive** is the single front door for files and folders. Defaults to `true`.
   */
  hideFilesCollection?: boolean;
  /**
   * When the `drive-purge` job deletes items trashed over 30 days ago, as a cron expression.
   * Defaults to daily at 03:17.
   */
  purgeCron?: string;
  /**
   * Changes to the hidden `drive-marks` collection, which holds what each person starred and opened.
   * By default people read and delete their own.
   */
  markOverrides?: Omit<CollectionOverrides, 'slug'>;
};

/**
 * Which list `GET /api/drive/browse` shows:
 * - `all`: everything at the root you can read (yours, shared, artifacts, unowned visible files)
 * - `yours` (or unset): what you own at the root
 * - `shared`: shared with you or everyone signed in
 * - `recent`: opened, newest first
 * - `starred`: starred items
 * - `trash`: what you own in the trash
 */
export type DriveView = (typeof DRIVE_VIEWS)[number];

/** How a listing is sorted: by name or by when it last changed, `-` for descending. */
export type DriveSort = (typeof DRIVE_SORTS)[number];

/** Type filter values accepted by `GET /api/drive/browse?type=`. */
export type DriveTypeFilter = 'all' | 'file' | 'image' | 'pdf' | 'artifact' | `artifact:${string}`;

/** Lightweight visual preview metadata for artifact cards in Drive's grid view. */
export type DriveArtifactPreview =
  | {
      kind: 'slides';
      headline?: string;
      slideCount: number;
      background?: string;
    }
  | {
      kind: 'document';
      snippet?: string;
    }
  | {
      kind: 'page';
      title?: string;
    }
  | {
      kind: 'generic';
      summary?: string;
    };

/** Metadata about one registered `ArtifactKind`, exposed to Drive's client for `+ New` and filters. */
export type DriveArtifactKindInfo = {
  slug: string;
  label: string;
  icon?: string;
  canCreate: boolean;
};

/** A browse result row. */
export type DriveEntry = {
  kind: DriveItemKind;
  id: DocID;
  name: string;
  /** Whether the signed-in person can change the item. Omitted by adapters without access information. */
  canEdit?: boolean;
  mimeType?: string | null;
  filesize?: number | null;
  /** The image the grid draws: the file's thumbnail, or the file itself when it has none. */
  url?: string | null;
  /** When `kind === 'artifact'`, the artifact kind slug (e.g. `'slides'`, `'document'`, `'page'`). */
  artifactKind?: string | null;
  /** When `kind === 'artifact'`, its originating chat id if created from chat. */
  artifactChat?: DocID | null;
  /** Lightweight card preview metadata for artifacts. */
  preview?: DriveArtifactPreview | null;
  owner?: DocID | null;
  /** The folder it sits in, or `null` at the root. */
  parent?: DocID | null;
  updatedAt: string;
  deletedAt?: string | null;
  /** Whether the person starred it. */
  starred?: boolean;
  /** When the person last opened it. */
  openedAt?: string | null;
};

/** `GET /api/drive/browse`'s answer. */
export type DriveBrowseResult = {
  breadcrumb: { id: DocID; name: string }[];
  items: DriveEntry[];
  nextCursor: string | null;
};

/**
 * `POST /api/drive/move-preview`'s answer: the people who gain or lose access through the move, and
 * general access before and after it, the highest across the items.
 */
export type DriveMovePreview = {
  gains: DocID[];
  loses: DocID[];
  everyone: { before: DriveLevel | null; after: DriveLevel | null };
};

/** `GET /api/drive/config`'s answer. */
export type DriveClientConfig = {
  filesSlug: string;
  foldersSlug: string;
  /** The field that files an item into its parent folder, such as `_h_folders`. */
  folderField: string;
  usersSlug: string;
  /** The signed-in person. */
  user: DocID;
  /** Present when chat artifacts are enabled and adopted into Drive. */
  artifactsSlug?: string;
  /** Registered artifact kinds available for filtering and `+ New` creation. */
  artifactKinds?: DriveArtifactKindInfo[];
};

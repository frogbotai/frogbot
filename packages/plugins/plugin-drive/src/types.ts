import type { DocID, FrogBotRequest } from 'frogbot';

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

/** The two kinds of item Drive holds. */
export type DriveItemKind = 'file' | 'folder';

/** A file or folder, as Drive's endpoints name one. */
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
   * Whether the request's user skips Drive's rule on every file and folder: read, update and
   * delete for good. The collections' own `access` still applies. Unset, nobody does.
   */
  userHasAccessToAll?: DriveUserHasAccessToAll;
  /** `false` leaves out the Drive page, its sidebar link and the admin chat's Save to Drive. */
  admin?: false;
  /** `false` leaves out the `drive_search`, `drive_read` and `drive_save` agent tools. */
  tools?: false;
  /**
   * When the `drive-purge` job deletes items trashed over 30 days ago, as a cron expression.
   * Defaults to daily at 03:17.
   */
  purgeCron?: string;
};

/** Which list `GET /api/drive/browse` shows: a folder of My Drive by default, or one of these. */
export type DriveView = 'shared' | 'recent' | 'starred' | 'trash';

/** A browse result row. */
export type DriveEntry = {
  kind: DriveItemKind;
  id: DocID;
  name: string;
  mimeType?: string | null;
  filesize?: number | null;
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
};

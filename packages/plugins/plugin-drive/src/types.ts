import type { DocID, FrogBotRequest } from 'frogbot';

/** Who a grant gives access to: one person, everyone with a role, or everyone signed in. */
export type DriveGrantTarget = 'user' | 'role' | 'everyone';

/** What a grant allows: `view` reads, `edit` also renames, moves, shares and uploads new versions. */
export type DriveLevel = 'view' | 'edit';

/** One entry in a file's or folder's `grants`. A folder's grants flow down to everything inside it. */
export type DriveGrant = {
  to: DriveGrantTarget;
  /** The person, when `to` is `user`. */
  user?: DocID | { id: DocID } | null;
  /** The role slug, when `to` is `role`. */
  role?: string | null;
  level: DriveLevel;
};

/** The two kinds of item Drive holds. */
export type DriveItemKind = 'file' | 'folder';

/** A file or folder, as Drive's endpoints name one. */
export type DriveItem = { kind: DriveItemKind; id: DocID };

/** Decides whether the request's user may change an item's grants. */
export type DriveCanShare = (args: {
  req: FrogBotRequest;
  item: DriveItem;
}) => boolean | Promise<boolean>;

export type DrivePluginOptions = {
  /** Who may change an item's grants. Defaults to anyone who can edit the item. */
  canShare?: DriveCanShare;
  /**
   * How many items a move or grant change recomputes within the request. A bigger subtree is
   * recomputed by the `drive-recompute` job, and is hidden from everyone the changed folder no
   * longer shares with until the job ends. Defaults to `200`.
   */
  recomputeLimit?: number;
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

/** `POST /api/drive/move-preview`'s answer: who gains or loses access through the move. */
export type DriveMovePreview = {
  gains: string[];
  loses: string[];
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
  /** Their roles, as Drive grants name them. */
  roles: string[];
};

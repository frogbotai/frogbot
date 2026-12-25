/** What a user may delete in a collection, and what Delete does by default. */
export type DeleteAccess = {
  hasDeletePermission: boolean;
  hasTrashPermission: boolean;
  /** `trash` when Delete moves records to the trash, `permanent` when it removes them; absent when neither is allowed. */
  mode?: 'permanent' | 'trash';
};

/**
 * Reads Payload's trash and permanent-delete permissions as booleans. Payload leaves a denied
 * trash permission `undefined`, and its list selection then falls back to the delete permission,
 * so a user who may only delete permanently would be offered Trash and refused by the server.
 */
export function deleteAccess({
  hasDeletePermission,
  hasTrashPermission,
  trash,
}: {
  hasDeletePermission?: unknown;
  hasTrashPermission?: unknown;
  trash?: unknown;
}): DeleteAccess {
  const canDelete = Boolean(hasDeletePermission);
  const canTrash = Boolean(trash) && Boolean(hasTrashPermission);

  return {
    hasDeletePermission: canDelete,
    hasTrashPermission: canTrash,
    mode: canTrash ? 'trash' : canDelete ? 'permanent' : undefined,
  };
}

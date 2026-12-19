import type { SanitizedDocumentPermissions } from 'payload';

/** Uses the same field-level update permission in Drive and in the document's Share field. */
export function mayUpdate(
  permissions: SanitizedDocumentPermissions | undefined,
  field: 'content' | 'viewers',
): boolean {
  if (!permissions?.update) return false;
  if (permissions.fields === true) return true;

  const access = permissions.fields?.[field];

  return access === true || access?.update === true;
}

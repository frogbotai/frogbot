import type { SanitizedDocumentPermissions } from 'payload';

/** Whether the person may update `field`, from the document's and the field's access. */
export function mayUpdate(
  permissions: SanitizedDocumentPermissions | undefined,
  field: 'content' | 'viewers',
): boolean {
  if (!permissions?.update) return false;
  if (permissions.fields === true) return true;

  const access = permissions.fields?.[field];

  return access === true || access?.update === true;
}

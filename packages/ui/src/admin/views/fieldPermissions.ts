import type { SanitizedFieldsPermissions } from 'payload';

/** Whether field permissions allow updating the field at a dot path, and every group above it. */
export function canUpdateField(
  fields: SanitizedFieldsPermissions | undefined,
  path: string,
): boolean {
  let permissions = fields;

  for (const key of path.split('.')) {
    if (permissions === true) return true;
    const permission = permissions?.[key];
    if (permission === true) return true;
    if (!permission?.update) return false;
    permissions = permission.fields;
  }

  return true;
}

/** Whether field permissions let the user set the field at a path on create. */
export function canCreateField(
  fields: SanitizedFieldsPermissions | undefined,
  path: string[],
): boolean {
  if (fields === undefined || fields === true) return true;

  const [name, ...rest] = path;
  const permission = fields[name];

  if (permission === true) return true;
  if (!permission?.create) return false;

  return rest.length === 0 || canCreateField(permission.fields, rest);
}

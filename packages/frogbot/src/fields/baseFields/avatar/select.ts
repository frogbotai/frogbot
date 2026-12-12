/** The read-only field `avatarField()` adds beside itself: the photo's address. */
export const AVATAR_URL_FIELD = 'avatarURL';

/** A field config, server or client, as far as finding an `avatarField()` needs. */
export type AvatarSelectField = {
  admin?: unknown;
  fields?: readonly AvatarSelectField[];
  name?: unknown;
  tabs?: readonly { fields?: readonly AvatarSelectField[]; name?: unknown }[];
  type?: unknown;
};

/** Whether a field was made by `avatarField()`. */
export function isAvatarField(field: { admin?: unknown }): boolean {
  const custom = (field.admin as { custom?: { frogbot?: { kind?: { type?: unknown } } } })?.custom;

  return custom?.frogbot?.kind?.type === 'avatar';
}

function avatarFieldName(fields: readonly AvatarSelectField[]): string | undefined {
  for (const field of fields) {
    if (isAvatarField(field) && typeof field.name === 'string') return field.name;

    if (typeof field.name !== 'string' && field.fields) {
      const found = avatarFieldName(field.fields);

      if (found) return found;
    }

    for (const tab of field.type === 'tabs' ? (field.tabs ?? []) : []) {
      const found = tab.name || !tab.fields ? undefined : avatarFieldName(tab.fields);

      if (found) return found;
    }
  }

  return undefined;
}

/**
 * The fields to add to a `select` so users read with `avatarURL`: the photo field and
 * `avatarURL`, or none when the collection has no `avatarField()`.
 */
export function avatarSelect(fields: readonly AvatarSelectField[] | undefined): string[] {
  const name = fields ? avatarFieldName(fields) : undefined;

  return name ? [name, AVATAR_URL_FIELD] : [];
}

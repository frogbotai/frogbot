import type { UserAvatarProps } from './user-avatar.js';

/** A user as any surface has them: a document, or the parts of one a list loaded. */
export type PictureUser = {
  /** The photo's address from `avatarField()`, read with every user. */
  avatarURL?: unknown;
  email?: unknown;
  id?: unknown;
};

/** What `userPicture` hands `UserAvatar`. */
export type UserPicture = Pick<UserAvatarProps, 'colorSeed' | 'email' | 'gravatar' | 'src'>;

/** The name of the virtual field `avatarField()` adds beside the photo. */
export const AVATAR_URL_FIELD = 'avatarURL';

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/**
 * The one way FrogBot draws a person: their `avatarField()` photo, else their Gravatar when
 * `admin.avatar` is `'gravatar'`, else initials colored by their id. Spread it into `UserAvatar`
 * with the name: `<UserAvatar {...userPicture({ avatar, user })} name={name} />`. Keys it can't
 * fill are left out, so props before the spread stay as fallbacks.
 */
export function userPicture({
  avatar,
  user,
}: {
  /** The app's `admin.avatar`. Only `'gravatar'` asks gravatar.com. */
  avatar?: unknown;
  user: PictureUser;
}): UserPicture {
  const { id } = user;
  const email = text(user.email);
  const src = text(user.avatarURL);

  return {
    ...(typeof id === 'number' || typeof id === 'string' ? { colorSeed: String(id) } : {}),
    ...(email ? { email } : {}),
    ...(avatar === 'gravatar' ? { gravatar: true } : {}),
    ...(src ? { src } : {}),
  };
}

type FieldLike = { admin?: unknown; name?: unknown; type?: unknown };

function avatarFieldName(fields: readonly FieldLike[]): string | undefined {
  for (const field of fields) {
    const custom = (field.admin as { custom?: { frogbot?: { kind?: { type?: unknown } } } })
      ?.custom;

    if (custom?.frogbot?.kind?.type === 'avatar' && typeof field.name === 'string') {
      return field.name;
    }

    const children = (field as { fields?: unknown }).fields;
    const tabs = (field as { tabs?: unknown }).tabs;
    if (typeof field.name !== 'string' && Array.isArray(children)) {
      const found = avatarFieldName(children as FieldLike[]);

      if (found) return found;
    }

    if (field.type === 'tabs' && Array.isArray(tabs)) {
      for (const tab of tabs as { fields?: FieldLike[]; name?: unknown }[]) {
        const found = tab.name || !tab.fields ? undefined : avatarFieldName(tab.fields);

        if (found) return found;
      }
    }
  }

  return undefined;
}

/**
 * The fields to add to a `select` so users read with `avatarURL`: the photo field and
 * `avatarURL`, or none when the collection has no `avatarField()`.
 */
export function avatarSelect(fields: readonly FieldLike[] | undefined): string[] {
  const name = fields ? avatarFieldName(fields) : undefined;

  return name ? [name, AVATAR_URL_FIELD] : [];
}

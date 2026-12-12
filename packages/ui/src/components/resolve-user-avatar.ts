import type { UserAvatarProps } from './user-avatar.js';

/** A user as any surface has them: a document, or the parts of one a list loaded. */
export type AvatarUser = {
  /** The photo's address from `avatarField()`, read with every user. */
  avatarURL?: unknown;
  email?: unknown;
  id?: unknown;
};

/** What `resolveUserAvatar` hands `UserAvatar`. */
export type ResolvedUserAvatar = Pick<UserAvatarProps, 'colorSeed' | 'email' | 'gravatar' | 'src'>;

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/**
 * The one way FrogBot draws a person: their `avatarField()` photo, else their Gravatar when
 * `admin.avatar` is `'gravatar'`, else initials colored by their id. Spread it into `UserAvatar`
 * with the name: `<UserAvatar {...resolveUserAvatar({ avatar, user })} name={name} />`. Keys it can't
 * fill are left out, so props before the spread stay as fallbacks.
 */
export function resolveUserAvatar({
  avatar,
  user,
}: {
  /** The app's `admin.avatar`. Only `'gravatar'` asks gravatar.com. */
  avatar?: unknown;
  user: AvatarUser;
}): ResolvedUserAvatar {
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

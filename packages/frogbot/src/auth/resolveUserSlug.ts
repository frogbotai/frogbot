import type { FrogBotConfig } from '../config/types.js';

/**
 * The slug of the collection that holds the app's users: its only auth collection, or the one `admin.user` names when
 * there are several. An app without one gets `users`, which FrogBot adds. Throws when there are several and `admin.user`
 * names none of them. Takes the config as a plugin receives it.
 */
export function resolveUserSlug(config: Pick<FrogBotConfig, 'collections' | 'admin'>): string {
  const authSlugs = config.collections
    .filter((c) => c.auth !== undefined && c.auth !== false)
    .map((c) => c.slug);

  if (authSlugs.length === 0) {
    return 'users';
  }

  if (authSlugs.length === 1) {
    return authSlugs[0];
  }

  const adminUser = config.admin?.user;
  if (adminUser === undefined) {
    throw new Error(
      `[frogbot] Multiple auth collections found (${authSlugs.join(', ')}). ` +
        'Set `admin.user` to the slug of your user collection.',
    );
  }

  if (!authSlugs.includes(adminUser)) {
    throw new Error(
      `[frogbot] \`admin.user\` is '${adminUser}' but no auth collection has that slug ` +
        `(found: ${authSlugs.join(', ')}).`,
    );
  }

  return adminUser;
}

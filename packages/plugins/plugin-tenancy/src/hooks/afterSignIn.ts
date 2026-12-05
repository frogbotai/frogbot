import type { CollectionAfterLoginHook, FrogBotRequest } from 'frogbot';

import { forgetTenants } from '../access.js';
import { clearNewOwner, setNewOwner } from '../collections/owner.js';
import { tenantNoun } from '../collections/utilities.js';
import type { TenancyResolvedOptions, TenantUser } from '../types.js';

/** "Colby's workspace", from the user's first name or else their email; "My workspace" with neither. */
export function personalTenantName(
  { name, email }: Pick<TenantUser, 'email' | 'name'>,
  noun: string,
): string {
  const fromName = typeof name === 'string' ? name.trim().split(/\s+/)[0] : '';
  const fromEmail = typeof email === 'string' ? email.split('@')[0].split(/[._+-]/)[0] : '';
  const first = fromName || fromEmail;

  if (!first) return `My ${noun}`;

  return `${first[0].toUpperCase()}${first.slice(1)}'s ${noun}`;
}

const emailOf = (user: TenantUser) =>
  typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';

async function mayClaim(
  req: FrogBotRequest,
  user: TenantUser,
  options: TenancyResolvedOptions,
): Promise<boolean> {
  if (options.claimInvites) return Boolean(await options.claimInvites({ req, user }));

  return !options.verifiesEmail || user._verified === true;
}

async function ensurePersonalTenant(
  req: FrogBotRequest,
  user: TenantUser,
  options: TenancyResolvedOptions,
): Promise<void> {
  const { membersSlug, tenantsSlug, personalTenant } = options;
  if (!personalTenant || personalTenant.skip?.(user) || !emailOf(user)) return;

  const { totalDocs } = await req.frogbot.count({
    collection: personalTenant.own ? tenantsSlug : membersSlug,
    where: personalTenant.own?.(user) ?? {
      user: { equals: user.id },
      role: { equals: 'owner' },
    },
    overrideAccess: true,
    req,
  });

  if (totalDocs > 0) return;

  const name = personalTenant.name?.(user) ?? personalTenantName(user, tenantNoun(options));

  setNewOwner(req, { id: user.id, email: emailOf(user) });
  try {
    await req.frogbot.create({
      collection: tenantsSlug,
      data: { ...personalTenant.data?.(user), name },
      overrideAccess: true,
      req,
    });
  } finally {
    clearNewOwner(req);
  }
}

/**
 * Claims the invites waiting for the user's email when `claimInvites` allows it (by default, once the email is
 * verified if the auth collection verifies email), then makes their own tenant when they own none.
 */
export function afterSignIn(options: TenancyResolvedOptions): CollectionAfterLoginHook {
  return async ({ user, req }) => {
    const member = user as TenantUser;
    const email = emailOf(member);

    if (email && (await mayClaim(req, member, options))) {
      await req.frogbot.update({
        collection: options.membersSlug,
        where: { email: { equals: email }, user: { exists: false } },
        data: { user: member.id },
        overrideAccess: true,
        req,
      });
    }

    await ensurePersonalTenant(req, member, options);
    forgetTenants(req);

    return user;
  };
}

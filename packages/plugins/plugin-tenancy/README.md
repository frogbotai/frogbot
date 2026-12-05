# @frogbotai/plugin-tenancy

Tenants and their members for a FrogBot application: teams, workspaces or organizations that people are invited to by email, each with a role. Your own collections become tenant-scoped with one line each.

```ts
import { tenancyPlugin, tenantScoped } from '@frogbotai/plugin-tenancy';
import { buildConfig } from 'frogbot';

export default buildConfig({
  secret: process.env.FROGBOT_SECRET!,
  db: databaseAdapter,
  collections: [
    { slug: 'users', auth: { verify: true }, fields: [] },
    { slug: 'notes', fields: [{ name: 'title', type: 'text' }] },
    tenantScoped(invoices, { roles: { read: 'editor', delete: 'owner' } }),
  ],
  plugins: [
    tenancyPlugin({
      collections: { notes: true },
      isSuperUser: (req) => req.user?.collection === 'users' && req.user.staff === true,
      personalTenant: true,
    }),
  ],
});
```

The plugin adds `tenants` and `members` collections after the auth collection. Each tenant has exactly one owner, its creator until `handOverTenant` moves ownership. Admins invite people by email before they have an account, and an invite links to nobody until the invitee signs in with that email (verified, when the auth collection verifies email).

A tenant-scoped collection gets a required tenant field that can't change after create. Every access operation is ANDed with tenant membership, so your own access still applies. The default roles are viewer to read, editor to create and update, and admin to delete. A user with no qualifying tenant gets `false`, never an empty `in`, so FrogBot search fails closed.

Memberships belong to the `authCollection` only. A user from another auth collection is never a member, whatever their ID. `handOverTenant` and `deleteTenant` take `by: 'owner' | 'superUser' | 'system'`, and each is checked; `system` is for seeds and jobs only. Base `isSuperUser` on a field users can't set themselves, never on email.

The plugin runs after `plugin-roles` (order 200), so it wraps access that `allow()` has already bound. It also scopes `team` memory to the request's tenant when the app declares no `team` scope.

The owner checks need a database adapter with transactions on (`transactionOptions: {}` for SQLite).

Full guide: [Tenancy](https://docs.frogbot.ai/plugins/tenancy).

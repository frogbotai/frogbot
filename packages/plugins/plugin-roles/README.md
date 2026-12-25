# @frogbotai/plugin-roles

Code-defined role assignment and access helpers for FrogBot.

## Install

```bash
pnpm add @frogbotai/plugin-roles
```

## Configure

```ts
import { allow, rolesPlugin } from '@frogbotai/plugin-roles';
import { buildConfig } from 'frogbot';

export default buildConfig({
  collections: [
    {
      slug: 'users',
      auth: true,
      fields: [],
    },
    {
      slug: 'projects',
      access: {
        create: allow({ role: 'member', own: 'owner' }),
        read: allow('finance', { role: 'member', own: 'owner' }),
      },
      fields: [{ name: 'owner', type: 'relationship', relationTo: 'users', required: true }],
    },
  ],
  plugins: [
    rolesPlugin({
      roles: ['admin', 'member', { slug: 'finance', label: 'Finance' }],
    }),
  ],
});
```

Configured roles are stored as slugs in a `roles` select field on the `users` collection. No field is added when `roles` is omitted or empty. Roles have no reserved or implicit behavior: `allow('finance')` grants only `finance`.

`allow()` accepts role slugs, ownership clauses, and native access functions. Boolean-only clauses work in collection and field access slots. Ownership or `Where` clauses work only in collection access slots. Boolean clauses also work on agent and tool `access`, for example `access: allow('finance')`. In AI access slots, read roles with `await getRoles(req)`.

## Predicates

```ts
import {
  getRoles,
  hasRole,
  isLoggedIn,
  ownRows,
  rolesOf,
  viaApiKey,
} from '@frogbotai/plugin-roles';

await getRoles(req);
hasRole(req, 'finance', 'auditor');
isLoggedIn(req);
ownRows(req, 'owner');
rolesOf(req);
viaApiKey(req);
```

## Custom Resolution

```ts
rolesPlugin({
  roles: ['admin', 'member'],
  resolveRoles: async (req) => {
    if (!req.user) return [];
    const { docs } = await req.frogbot.find({
      collection: 'memberships',
      where: { user: { equals: req.user.id } },
      overrideAccess: true,
      depth: 0,
      pagination: false,
      req,
    });

    return docs.map((membership) => membership.role);
  },
});
```

`resolveRoles` may be async, for example to read a `memberships` collection with `overrideAccess: true`. Its result is cached per user object, so it runs once per request and once per agent turn. Slugs that aren't listed are dropped. With an async resolver, use `allow()` or `await getRoles(req)`; `hasRole` and `rolesOf` always throw. `rolesPlugin()` and `rolesPlugin({ roles: [] })` are no-ops.

Use `defaultRole` to assign new users that omit `roles`. The injected `roles` field uses default field access; set `rolesFieldAccess`, for example `{ update: allow('admin') }`, to restrict who assigns roles. To make the first user an admin, so the person who sets up the app can manage it, list `firstUserIsAdmin` in the users collection's `hooks.beforeChange`. Assign any other privileged role explicitly through FrogBot's Local API or a seed script.

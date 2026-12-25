# @frogbotai/plugin-multi-tenant

Keep each client's records apart: a `tenant` field on the collections you name, lists and access scoped to the picked tenant, and a tenant picker in the sidebar, under the logo.

```ts
import { multiTenantPlugin } from '@frogbotai/plugin-multi-tenant';
import { buildConfig } from 'frogbot';

export default buildConfig({
  collections: [
    { slug: 'users', auth: true, fields: [] },
    { slug: 'tenants', admin: { useAsTitle: 'name' }, fields: [{ name: 'name', type: 'text' }] },
    { slug: 'projects', fields: [{ name: 'title', type: 'text' }] },
  ],
  plugins: [multiTenantPlugin({ tenantsSlug: 'tenants', collections: { projects: {} } })],
});
```

See the [Multi-tenant docs](https://docs.frogbot.ai/plugins/multi-tenant) for every option.

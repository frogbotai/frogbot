# @frogbotai/plugin-audit-log

Records who changed each document, what changed, and when. Entries are saved in an `audit-logs` collection that signed-in users can read and nobody can create, update or delete through the API. `activityField()` shows a record's history on its edit page.

```bash
pnpm add @frogbotai/plugin-audit-log
```

```ts
import { auditLogPlugin } from '@frogbotai/plugin-audit-log';
import { buildConfig } from 'frogbot';

export default buildConfig({
  collections: [
    { slug: 'users', auth: true, fields: [] },
    { slug: 'posts', fields: [{ name: 'title', type: 'text' }] },
  ],
  plugins: [auditLogPlugin({ collections: ['posts'] })],
});
```

Without `collections`, every collection is audited.

See the [audit log documentation](https://docs.frogbot.ai/plugins/audit-log).

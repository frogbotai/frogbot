# @frogbotai/plugin-notifications

In-app notifications for FrogBot: a bell in the admin header with the unread count, an inbox at `/admin/notifications`, and `notify()` to send one from any hook, endpoint or job. With `@frogbotai/plugin-comments`, a new @mention notifies the person mentioned.

```bash
pnpm add @frogbotai/plugin-notifications
```

```ts
import { notificationsPlugin } from '@frogbotai/plugin-notifications';
import { buildConfig } from 'frogbot';

export default buildConfig({
  collections: [{ slug: 'users', auth: true, fields: [] }],
  plugins: [notificationsPlugin()],
});
```

See the [notifications documentation](https://docs.frogbot.ai/plugins/notifications).

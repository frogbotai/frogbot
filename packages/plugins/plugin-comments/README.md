# @frogbotai/plugin-comments

Rich text comments with @mentions on any FrogBot record. Comments live in their own `comments` collection, so a comment isn't an edit of the record: it writes no audit entry or version, and commenters don't need update access.

```bash
pnpm add @frogbotai/plugin-comments
```

```ts
import { commentsPlugin } from '@frogbotai/plugin-comments';
import { buildConfig } from 'frogbot';

export default buildConfig({
  collections: [
    { slug: 'users', auth: true, fields: [] },
    { slug: 'deals', fields: [{ name: 'name', type: 'text' }] },
  ],
  plugins: [commentsPlugin({ collections: ['deals'] })],
});
```

Each listed collection gets a comments field after its own fields. To put it somewhere else, such as in a tab, place `commentsField()` yourself.

See the [comments documentation](https://docs.frogbot.ai/plugins/comments).

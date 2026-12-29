# @frogbotai/plugin-drive

Turns a FrogBot app's files into a drive: a Drive page in the admin, folders, sharing that flows down from folders, file versions, Starred, Recent and Trash, and search by the words inside a file. `driveTools` let agents search, read and save files with the access of the person they work for.

```bash
pnpm add @frogbotai/plugin-drive
```

```ts
import { drivePlugin, driveTools } from '@frogbotai/plugin-drive';
import { buildConfig } from 'frogbot';

export default buildConfig({
  collections: [
    { slug: 'users', auth: true, fields: [] },
    {
      slug: 'files',
      file: true,
      upload: true,
      fields: [],
      search: { content: { lexical: { fields: ['text'] } } },
    },
  ],
  plugins: [drivePlugin()],
  tools: [...driveTools],
});
```

Drive uses the collections marked `file: true` and `folders: true`, and adds them when the app has none. The `search` line is what finds words inside files; without it, Drive searches names. List `driveTools` in one agent's `tools` instead to give them to that agent only.

See the [Drive documentation](https://docs.frogbot.ai/plugins/drive).

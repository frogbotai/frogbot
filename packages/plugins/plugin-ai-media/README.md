# @frogbotai/plugin-ai-media

Image and video tools for FrogBot agents. An agent makes images and video clips with the models you list, and the chat shows each one. They are saved as files of the chat, or in an upload collection you choose. Videos run as background jobs, so they survive a reload or a restart.

```bash
pnpm add @frogbotai/plugin-ai-media
```

```ts
import { aiMediaPlugin, imageTools, videoTools } from '@frogbotai/plugin-ai-media';
import { buildConfig } from 'frogbot';
import { general } from 'frogbot/agents';

export default buildConfig({
  ai: { defaultModel: 'openai/gpt-5.4-mini', providers: { openai: true, xai: true } },
  collections: [{ slug: 'users', auth: true, fields: [] }],
  agents: [
    general({
      tools: [
        ...imageTools({ models: ['xai/grok-imagine-image'] }),
        ...videoTools({ models: ['xai/grok-imagine-video'] }),
      ],
    }),
  ],
  plugins: [aiMediaPlugin()],
});
```

See the [AI media documentation](https://docs.frogbot.ai/plugins/ai-media).

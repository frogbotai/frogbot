# @frogbotai/plugin-slides

Slide decks that FrogBot agents write and people edit beside the chat, with themes, speaker notes, a fullscreen presenter, and export to PowerPoint, PDF, HTML and PNG. Every agent gets them, except subagents and hidden agents; pass `agents` to choose which.

```bash
pnpm add @frogbotai/plugin-slides
```

```ts
import { slidesPlugin } from '@frogbotai/plugin-slides';
import { buildConfig } from 'frogbot';
import { general } from 'frogbot/agents';

export default buildConfig({
  ai: { defaultModel: 'openai/gpt-5.4-mini', providers: { openai: true } },
  collections: [{ slug: 'users', auth: true, fields: [] }],
  agents: [general()],
  plugins: [slidesPlugin({ agents: ['general'] })],
});
```

A deck is an artifact. See the [artifacts documentation](https://docs.frogbot.ai/chat/artifacts).

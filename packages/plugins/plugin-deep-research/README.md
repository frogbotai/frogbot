# @frogbotai/plugin-deep-research

Lets FrogBot agents research a question on the web in the background and write a long markdown report with numbered citations, which opens beside the chat. Agents get it by listing `deepResearch`, and `readResearch` to read a finished report.

```bash
pnpm add @frogbotai/plugin-deep-research @frogbotai/piece-brave-search
```

```ts
import { createBraveSearch } from '@frogbotai/piece-brave-search';
import { deepResearch, deepResearchPlugin, readResearch } from '@frogbotai/plugin-deep-research';
import { buildConfig } from 'frogbot';
import { general } from 'frogbot/agents';

const braveSearch = createBraveSearch({ auth: { apiKey: process.env.BRAVE_API_KEY! } });

export default buildConfig({
  ai: { defaultModel: 'openai/gpt-5.4-mini', providers: { openai: true } },
  collections: [
    { slug: 'users', auth: true, fields: [] },
    { slug: 'files', file: true, upload: true, fields: [] },
  ],
  agents: [general({ tools: [deepResearch, readResearch] })],
  plugins: [deepResearchPlugin({ search: braveSearch.searchWeb })],
});
```

See the [deep research documentation](https://docs.frogbot.ai/plugins/deep-research).

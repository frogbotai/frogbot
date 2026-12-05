import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { aiPolicyPlugin } from '@frogbotai/plugin-ai-policy';
import type { FrogBotConfig } from 'frogbot';
import { buildConfig } from 'frogbot';
import { documentArtifact, general, pageArtifact } from 'frogbot/agents';

import { Users } from './collections/Users';
import { slidesArtifact } from './slides/kind';

const config: FrogBotConfig = {
  secret: process.env.FROGBOT_SECRET ?? 'dev-secret-change-me',
  db: sqliteAdapter({
    client: { url: process.env.DATABASE_URL ?? 'file:./frogbot.db' },
  }),
  collections: [Users],
  ai: { defaultModel: 'openai/gpt-5.4-mini', providers: { openai: true } },
  agents: [
    general({ artifacts: [documentArtifact, pageArtifact, slidesArtifact] }),
  ],
  plugins: [aiPolicyPlugin()],
};

export default buildConfig(config);

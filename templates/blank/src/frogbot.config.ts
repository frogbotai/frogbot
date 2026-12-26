import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { aiPolicyPlugin } from '@frogbotai/plugin-ai-policy';
import { dojo } from '@frogbotai/plugin-dojo';
import { drivePlugin, driveTools } from '@frogbotai/plugin-drive';
import { lexicalEditor } from '@frogbotai/richtext-lexical';
import { sharpTransformer } from '@frogbotai/transformer-sharp';
import type { FrogBotConfig } from 'frogbot';
import { buildConfig } from 'frogbot';
import { general } from 'frogbot/agents';
import { todoTools } from 'frogbot/tools';

import { assistant } from './agents/assistant';
import { Files } from './collections/Files';
import { Users } from './collections/Users';

const config: FrogBotConfig = {
  secret: process.env.FROGBOT_SECRET || '',
  db: sqliteAdapter({
    client: { url: process.env.DATABASE_URL || '' },
  }),
  editor: lexicalEditor(),
  collections: [Users, Files],
  tools: [...todoTools, ...driveTools],
  ai: {
    defaultModel: 'openai/gpt-5.4-mini',
    providers: { openai: true },
  },
  admin: { autoLogin: {} },
  agents: [general(), assistant],
  plugins: [aiPolicyPlugin(), dojo(), drivePlugin()],
  upload: {
    transformers: [
      sharpTransformer({
        collections: {
          files: {
            variants: [
              {
                name: 'thumbnail',
                width: 480,
                formatOptions: { format: 'webp' },
              },
            ],
          },
        },
      }),
    ],
  },
};

export default buildConfig(config);

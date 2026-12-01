import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { aiPolicyPlugin } from '@frogbotai/plugin-ai-policy';
import { aiUsagePlugin } from '@frogbotai/plugin-ai-usage';
import { apiKeysPlugin } from '@frogbotai/plugin-api-keys';
import { dojo } from '@frogbotai/plugin-dojo';
import { lexicalEditor } from '@frogbotai/richtext-lexical';
import { sharpTransformer } from '@frogbotai/transformer-sharp';
import type { FrogBotConfig } from 'frogbot';
import { buildConfig } from 'frogbot';
import { general } from 'frogbot/agents';

import { Files } from './collections/Files';
import { UsageLogs } from './collections/UsageLogs';
import { Users } from './collections/Users';
import { apiKeyAccess, canRevokeAnyKey, roles, usageAccess } from './roles';

const config: FrogBotConfig = {
  secret: process.env.FROGBOT_SECRET || '',
  db: sqliteAdapter({
    client: { url: process.env.DATABASE_URL || '' },
  }),
  editor: lexicalEditor(),
  collections: [Users, Files, UsageLogs],
  ai: {
    defaultModel: 'bedrock/global.anthropic.claude-haiku-4-5-20251001-v1:0',
    providers: { bedrock: { region: process.env.AWS_REGION || 'us-east-1' } },
  },
  admin: {
    dashboard: {
      widgets: [
        {
          slug: 'connect',
          Component: '/components/ConnectWidget#ConnectWidget',
          label: 'Connect a client',
          minWidth: 'medium',
        },
      ],
      defaultLayout: [
        { widgetSlug: 'welcome', width: 'full' },
        { widgetSlug: 'connect', width: 'full' },
      ],
    },
  },
  agents: [general()],
  plugins: [
    aiPolicyPlugin(),
    aiUsagePlugin({ access: usageAccess }),
    apiKeysPlugin({ canRevokeAnyKey, collection: { access: apiKeyAccess } }),
    dojo(),
    roles,
  ],
  upload: { transformers: [sharpTransformer()] },
};

export default buildConfig(config);

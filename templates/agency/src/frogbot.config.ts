import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { createBraveSearch } from '@frogbotai/piece-brave-search';
import { aiPolicyPlugin } from '@frogbotai/plugin-ai-policy';
import { apiKeysPlugin } from '@frogbotai/plugin-api-keys';
import { auditLogPlugin } from '@frogbotai/plugin-audit-log';
import { commentsPlugin } from '@frogbotai/plugin-comments';
import { deepResearchPlugin } from '@frogbotai/plugin-deep-research';
import { dojo } from '@frogbotai/plugin-dojo';
import { drivePlugin, driveTools } from '@frogbotai/plugin-drive';
import { importExportPlugin } from '@frogbotai/plugin-import-export';
import { mcpPlugin } from '@frogbotai/plugin-mcp';
import { notificationsPlugin } from '@frogbotai/plugin-notifications';
import { lexicalEditor } from '@frogbotai/richtext-lexical';
import { sharpTransformer } from '@frogbotai/transformer-sharp';
import type { FrogBotConfig } from 'frogbot';
import { buildConfig } from 'frogbot';
import { general } from 'frogbot/agents';
import { databaseMemory } from 'frogbot/memory';
import { todoTools } from 'frogbot/tools';

import { assistant } from './agents/assistant';
import { memoryAccess } from './agents/memory';
import { Clients } from './collections/Clients';
import { Contacts } from './collections/Contacts';
import { Deals } from './collections/Deals';
import { Files } from './collections/Files';
import { Invoices } from './collections/Invoices';
import { Media } from './collections/Media';
import { Meetings } from './collections/Meetings';
import { Playbooks } from './collections/Playbooks';
import { Projects } from './collections/Projects';
import { Tasks } from './collections/Tasks';
import { TimeEntries } from './collections/TimeEntries';
import { Updates } from './collections/Updates';
import { Users } from './collections/Users';
import { homeLayout, homeWidgets } from './components/home/layout';
import { importExport } from './importExport';
import { markOverdueTask } from './jobs/markOverdue';
import { launchKeys, launchKit } from './launch';
import { auditLogAccess, roles } from './roles';
import { seedEndpoint } from './seed/endpoint';

const config: FrogBotConfig = {
  secret: process.env.FROGBOT_SECRET || '',
  serverURL: process.env.SERVER_URL || undefined,
  db: sqliteAdapter({
    client: { url: process.env.DATABASE_URL || '' },
  }),
  editor: lexicalEditor(),
  collections: [
    Projects,
    Tasks,
    Meetings,
    Clients,
    Contacts,
    Deals,
    TimeEntries,
    Invoices,
    Updates,
    Playbooks,
    Users,
    Files,
    Media,
  ],
  endpoints: [seedEndpoint()],
  jobs: { tasks: [markOverdueTask] },
  tools: [...todoTools, ...driveTools],
  ai: {
    defaultModel: 'openai/gpt-5.4-mini',
    providers: { openai: true },
  },
  admin: {
    autoLogin: {},
    components: {
      beforeDashboard: ['/components/SeedPanel#SeedPanel'],
      navSections: [
        '@frogbotai/ui/admin/rsc#CollectionsSection',
        '@frogbotai/ui/admin/rsc#RecentsSection',
      ],
    },
    dashboard: { widgets: homeWidgets, defaultLayout: homeLayout },
  },
  agents: [assistant, general()],
  memory: databaseMemory({ access: memoryAccess }),
  plugins: [
    aiPolicyPlugin(),
    dojo(),
    roles,
    auditLogPlugin({ overrides: { access: auditLogAccess } }),
    commentsPlugin(),
    notificationsPlugin(),
    drivePlugin(),
    importExportPlugin(importExport),
    apiKeysPlugin(),
    mcpPlugin(),
    deepResearchPlugin({
      search: createBraveSearch(
        process.env.BRAVE_API_KEY
          ? { auth: { apiKey: process.env.BRAVE_API_KEY } }
          : undefined,
      ).searchWeb,
    }),
    ...launchKit(launchKeys()),
  ],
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

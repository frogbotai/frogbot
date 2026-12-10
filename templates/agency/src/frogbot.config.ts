import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { createBraveSearch } from '@frogbotai/piece-brave-search';
import { aiPolicyPlugin } from '@frogbotai/plugin-ai-policy';
import { apiKeysPlugin } from '@frogbotai/plugin-api-keys';
import { auditLogPlugin } from '@frogbotai/plugin-audit-log';
import { commentsPlugin } from '@frogbotai/plugin-comments';
import { deepResearchPlugin } from '@frogbotai/plugin-deep-research';
import { dojo } from '@frogbotai/plugin-dojo';
import { drivePlugin } from '@frogbotai/plugin-drive';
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
import { importExport } from './importExport';
import { auditLogAccess, roles } from './roles';
import { seedEndpoint } from './seed/endpoint';

const config: FrogBotConfig = {
  secret: process.env.FROGBOT_SECRET || '',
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
  tools: [...todoTools],
  ai: {
    defaultModel: 'openai/gpt-5.4-mini',
    providers: { openai: true },
  },
  admin: {
    components: {
      beforeDashboard: ['/components/SeedPanel#SeedPanel'],
      navSections: [
        '@frogbotai/ui/admin/rsc#CollectionsSection',
        '@frogbotai/ui/admin/rsc#RecentsSection',
      ],
    },
    dashboard: {
      widgets: [],
      defaultLayout: ({ req }) => [
        { widgetSlug: 'welcome', width: 'full' },
        {
          widgetSlug: 'collection-query',
          width: 'full',
          data: {
            title: 'My tasks',
            relatedCollection: 'tasks',
            where: {
              and: [
                { completed: { not_equals: true } },
                ...(req.user ? [{ assignee: { equals: req.user.id } }] : []),
              ],
            },
            sortField: 'dueDate',
            sortDirection: 'asc',
            limit: 8,
            fields: ['project', 'status', 'dueDate'],
          },
        },
      ],
    },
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
      agents: process.env.BRAVE_API_KEY ? undefined : [],
    }),
  ],
  upload: { transformers: [sharpTransformer()] },
};

export default buildConfig(config);

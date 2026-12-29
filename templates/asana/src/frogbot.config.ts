import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { aiPolicyPlugin } from '@frogbotai/plugin-ai-policy';
import { auditLogPlugin } from '@frogbotai/plugin-audit-log';
import { commentsPlugin } from '@frogbotai/plugin-comments';
import { dojo } from '@frogbotai/plugin-dojo';
import { drivePlugin, driveTools } from '@frogbotai/plugin-drive';
import { importExportPlugin } from '@frogbotai/plugin-import-export';
import { lexicalEditor } from '@frogbotai/richtext-lexical';
import { sharpTransformer } from '@frogbotai/transformer-sharp';
import type { FrogBotConfig } from 'frogbot';
import { buildConfig } from 'frogbot';
import { general } from 'frogbot/agents';
import { todoTools } from 'frogbot/tools';

import { assistant } from './agents/assistant';
import { Files } from './collections/Files';
import { Projects } from './collections/Projects';
import { Tasks } from './collections/Tasks';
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
  collections: [Projects, Tasks, Users, Files],
  endpoints: [seedEndpoint()],
  tools: [...todoTools, ...driveTools],
  ai: {
    defaultModel: 'openai/gpt-5.4-mini',
    providers: { openai: true },
  },
  admin: {
    autoLogin: {},
    components: {
      beforeDashboard: ['/components/SeedPanel#SeedPanel'],
    },
    dashboard: {
      widgets: [
        {
          slug: 'projects',
          Component: '/components/ProjectsWidget#ProjectsWidget',
          label: 'Projects',
          minWidth: 'small',
        },
      ],
      defaultLayout: ({ req }) => [
        { widgetSlug: 'welcome', width: 'full' },
        {
          widgetSlug: 'collection-query',
          width: 'large',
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
            fields: ['project', 'status'],
          },
        },
        { widgetSlug: 'projects', width: 'small' },
      ],
    },
  },
  agents: [general(), assistant],
  plugins: [
    aiPolicyPlugin(),
    dojo(),
    roles,
    auditLogPlugin({ overrides: { access: auditLogAccess } }),
    commentsPlugin(),
    drivePlugin(),
    importExportPlugin(importExport),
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

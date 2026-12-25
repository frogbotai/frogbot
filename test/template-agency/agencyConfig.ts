import { aiPolicyPlugin } from '@frogbotai/plugin-ai-policy';
import { auditLogPlugin } from '@frogbotai/plugin-audit-log';
import { commentsPlugin } from '@frogbotai/plugin-comments';
import { drivePlugin, driveTools } from '@frogbotai/plugin-drive';
import { importExportPlugin } from '@frogbotai/plugin-import-export';
import { notificationsPlugin } from '@frogbotai/plugin-notifications';
import { lexicalEditor } from '@frogbotai/richtext-lexical';
import { general } from 'frogbot/agents';
import { databaseMemory } from 'frogbot/memory';

import { assistant } from '../../templates/agency/src/agents/assistant.js';
import { memoryAccess } from '../../templates/agency/src/agents/memory.js';
import { Clients } from '../../templates/agency/src/collections/Clients.js';
import { Contacts } from '../../templates/agency/src/collections/Contacts.js';
import { Deals } from '../../templates/agency/src/collections/Deals.js';
import { Files } from '../../templates/agency/src/collections/Files.js';
import { Invoices } from '../../templates/agency/src/collections/Invoices.js';
import { Media } from '../../templates/agency/src/collections/Media.js';
import { Meetings } from '../../templates/agency/src/collections/Meetings.js';
import { Playbooks } from '../../templates/agency/src/collections/Playbooks.js';
import { Projects } from '../../templates/agency/src/collections/Projects.js';
import { Tasks } from '../../templates/agency/src/collections/Tasks.js';
import { TimeEntries } from '../../templates/agency/src/collections/TimeEntries.js';
import { Updates } from '../../templates/agency/src/collections/Updates.js';
import { Users } from '../../templates/agency/src/collections/Users.js';
import { importExport, managedRuns } from '../../templates/agency/src/importExport.js';
import { markOverdueTask } from '../../templates/agency/src/jobs/markOverdue.js';
import { type LaunchKeys, launchKit } from '../../templates/agency/src/launch/index.js';
import { auditLogAccess, roles } from '../../templates/agency/src/roles.js';
import { seedEndpoint } from '../../templates/agency/src/seed/endpoint.js';
import { buildTestConfig } from '../__helpers/shared/buildTestConfig.js';
import { brokenSeedError, brokenSeedPath, filesDir, importsDir, mediaDir } from './shared.js';

/** The Agency template's config for tests, with the launch kit's `keys` (none by default). */
export const agencyTestConfig = ({
  keys = {},
  serverURL,
}: { keys?: LaunchKeys; serverURL?: string } = {}) =>
  buildTestConfig({
    ...(serverURL ? { serverURL } : {}),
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
      { ...Files, upload: { staticDir: filesDir } },
      {
        ...Media,
        upload: { ...(typeof Media.upload === 'object' ? Media.upload : {}), staticDir: mediaDir },
      },
    ],
    endpoints: [
      seedEndpoint(),
      {
        ...seedEndpoint(() => Promise.reject(new Error(brokenSeedError))),
        path: brokenSeedPath,
      },
    ],
    jobs: { tasks: [markOverdueTask] },
    tools: [...driveTools],
    ai: { defaultModel: 'openai/gpt-5.4-mini', providers: { openai: true } },
    agents: [assistant, general()],
    memory: databaseMemory({ access: memoryAccess }),
    plugins: [
      aiPolicyPlugin(),
      roles,
      auditLogPlugin({ overrides: { access: auditLogAccess } }),
      commentsPlugin(),
      notificationsPlugin(),
      drivePlugin(),
      importExportPlugin({
        ...importExport,
        overrideImportCollection: async ({ collection }) => ({
          ...(await managedRuns({ collection })),
          upload: {
            ...(typeof collection.upload === 'object' ? collection.upload : {}),
            staticDir: importsDir,
          },
        }),
      }),
      ...launchKit(keys),
    ],
  });

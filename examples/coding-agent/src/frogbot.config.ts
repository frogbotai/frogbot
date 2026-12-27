import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { environmentsPlugin } from '@frogbotai/plugin-environments';
import { smolvmAdapter } from '@frogbotai/vm-smolvm';
import { buildConfig } from 'frogbot';

import { coder, githubCoder } from './agents/coder';
import { worker } from './agents/worker';
import { Tasks } from './collections/Tasks';
import { Users } from './collections/Users';
import { github, playground } from './environments';
import { doTask } from './tasks/job';
import { workspaceEndpoints } from './workspace/endpoints';

export default buildConfig({
  secret: process.env.FROGBOT_SECRET ?? 'dev-secret-change-me',
  db: sqliteAdapter({
    client: { url: process.env.DATABASE_URL ?? 'file:./frogbot.db' },
  }),
  collections: [Tasks, Users],
  ai: { defaultModel: 'openai/gpt-5.4-mini', providers: { openai: true } },
  admin: {
    autoLogin: {},
    components: { actions: ['/components/VMStatus#VMStatus'] },
  },
  agents: [coder, ...(githubCoder ? [githubCoder] : []), worker],
  vm: smolvmAdapter({ url: process.env.SMOLVM_URL ?? 'http://127.0.0.1:8080' }),
  plugins: [
    environmentsPlugin({
      environments: github ? [playground, github] : [playground],
    }),
  ],
  jobs: {
    tasks: [doTask],
    autoRun: [{ cron: '*/2 * * * * *', limit: 4, silent: true }],
  },
  endpoints: workspaceEndpoints,
});

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { buildConfig } from 'frogbot';

import { Memos } from './collections/Memos';
import { Notes } from './collections/Notes';
import { Pages } from './collections/Pages';
import { Users } from './collections/Users';
import { pagesSlug, serverURL } from './shared';

export default buildConfig({
  secret: process.env.FROGBOT_SECRET || '',
  db: sqliteAdapter({
    client: { url: process.env.DATABASE_URL || '' },
  }),
  collections: [Users, Pages, Memos, Notes],
  typescript: { autoGenerate: false },
  admin: {
    avatar: 'default',
    components: {
      afterAccountMenu: ['/components/AccountMenuProbes#AfterAccount'],
      beforeAccountMenu: ['/components/AccountMenuProbes#BeforeAccount'],
      logout: { Button: '/components/AccountMenuProbes#LogoutProbe' },
    },
    livePreview: {
      url: ({ data, req }) => (req.frogbot ? `${serverURL}/pages/${data.slug}` : null),
      collections: [pagesSlug],
      breakpoints: [{ label: 'Mobile', name: 'mobile', width: 375, height: 667 }],
    },
  },
  ai: {
    providers: {
      browser: {
        type: 'openai-compatible',
        baseUrl: 'http://127.0.0.1:9/v1',
        apiKey: 'browser-provider-key',
        models: [{ id: 'unused', mode: 'chat' }],
      },
    },
  },
  agents: [
    {
      slug: 'assistant',
      model: 'browser/unused',
      instructions: 'Edit pages.',
      access: ({ req }) => Boolean(req.user),
    },
  ],
});

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { apiKeysPlugin } from '@frogbotai/plugin-api-keys';
import { auditLogPlugin } from '@frogbotai/plugin-audit-log';
import { buildConfig, type FrogBotConfig } from 'frogbot';

import {
  Briefs,
  Cards,
  Contacts,
  FieldNotes,
  Journal,
  Memos,
  Notes,
  Reviews,
  Scraps,
  Tickets,
  Todos,
} from './collections/PanelLab';
import { Posts } from './collections/Posts';
import { Users } from './collections/Users';

const config: FrogBotConfig = {
  secret: process.env.FROGBOT_SECRET || '',
  db: sqliteAdapter({ client: { url: process.env.DATABASE_URL || '' } }),
  collections: [
    Users,
    Posts,
    Notes,
    Journal,
    Reviews,
    Briefs,
    Memos,
    Cards,
    Tickets,
    Scraps,
    Todos,
    Contacts,
    FieldNotes,
  ],
  plugins: [apiKeysPlugin(), auditLogPlugin({ collections: ['tickets'] })],
  admin: {
    avatar: 'default',
    meta: { titleSuffix: '- Field Lab', openGraph: { siteName: 'Field Lab' } },
    dashboard: {
      defaultLayout: ({ req }) => [
        {
          data: {
            heading: `Default dashboard (${Object.keys(req.frogbot.collections).length})`,
          },
          widgetSlug: 'lab-welcome',
          width: 'medium',
        },
        {
          widgetSlug: 'lab-activity',
          width: 'small',
        },
      ],
      widgets: [
        {
          slug: 'lab-welcome',
          label: 'Welcome summary',
          Component: '/components/DashboardWidgets#WelcomeWidgetComponent',
          fields: [{ name: 'heading', type: 'text', required: true }],
          minWidth: 'small',
          maxWidth: 'large',
        },
        {
          slug: 'lab-activity',
          label: 'Activity summary',
          Component: '/components/DashboardWidgets#ActivityWidgetComponent',
          minWidth: 'small',
          maxWidth: 'medium',
        },
      ],
    },
    components: {
      beforeLogin: ['/components/LinkProbe#LoginLinkProbe'],
      logout: { Button: '/components/LinkProbe#LogoutLinkProbe' },
      navItems: [
        { label: 'New Chat', path: '/collections/chats/create', icon: 'pencil-edit' },
        { label: 'Reports', path: '/reports', icon: 'home' },
        { label: 'All posts', path: '/collections/posts', icon: '/components/NavIcon#NavIcon' },
      ],
      views: {
        reports: { Component: '/components/ReportsView#ReportsView', path: '/reports' },
        titledReport: {
          Component: '/components/ReportsView#ReportsView',
          meta: { title: 'Titled report' },
          path: '/titled-report',
        },
      },
    },
  },
  settings: [
    {
      label: 'Robot',
      path: 'robot',
      Component: '/components/SettingsPage#SettingsPage',
      icon: 'robot',
    },
    {
      label: 'Usage',
      path: 'usage',
      Component: '/components/SettingsPage#SettingsPage',
      icon: { path: '/components/NavIcon', exportName: 'NavIcon' },
    },
  ],
};

export default buildConfig(config);

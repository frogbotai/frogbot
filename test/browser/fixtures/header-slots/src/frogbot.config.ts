import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { buildConfig } from 'frogbot';

import { filesSlug, tasksSlug } from '../shared';

const slot = (name: string) => `/components/Slots#${name}`;

export default buildConfig({
  secret: process.env.FROGBOT_SECRET || 'browser-header-slots-secret',
  db: sqliteAdapter({ client: { url: process.env.DATABASE_URL || 'file:./frogbot.db' } }),
  typescript: { autoGenerate: false },
  localization: { defaultLocale: 'en', locales: ['en', 'fr'] },
  admin: {
    importMap: { autoGenerate: false },
    components: {
      actions: [slot('RootActions')],
      afterAccountMenu: [slot('AfterAccountMenu')],
      afterNavLinks: [slot('AfterNav')],
      beforeAccountMenu: [slot('BeforeAccountMenu')],
      beforeNavLinks: [slot('BeforeNav')],
      header: [slot('RootHeader')],
    },
  },
  collections: [
    { slug: 'users', auth: true, fields: [] },
    {
      slug: tasksSlug,
      admin: {
        components: {
          CreateButton: slot('CreateButton'),
          Description: slot('Description'),
          edit: { views: { default: { actions: [slot('EditActions')] } } },
        },
        useAsTitle: 'title',
        views: [
          {
            type: 'list',
            components: {
              actions: [slot('ListActions')],
              afterTable: [slot('AfterTable')],
              afterView: [slot('AfterView')],
              beforeTable: [slot('BeforeTable')],
              beforeView: [slot('BeforeView')],
              menuItems: [slot('MenuItem')],
              NoResults: slot('NoResults'),
              toolbar: [slot('Toolbar')],
            },
          },
          {
            type: 'board',
            groupBy: 'status',
            components: { actions: [slot('BoardActions')] },
          },
        ],
      },
      fields: [
        { name: 'title', type: 'text', required: true },
        {
          name: 'status',
          type: 'select',
          defaultValue: 'todo',
          options: [
            { label: 'To do', value: 'todo' },
            { label: 'Done', value: 'done' },
          ],
        },
      ],
      trash: true,
    },
    { slug: filesSlug, upload: true, fields: [] },
  ],
});

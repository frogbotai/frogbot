import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { APIError, buildConfig } from 'frogbot';

import { filesSlug, tasksSlug } from '../shared';

const refused = (title: unknown) => typeof title === 'string' && title.startsWith('Undeletable');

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
      afterNav: [slot('AfterNavSlot')],
      afterNavLinks: [slot('AfterNav')],
      beforeAccountMenu: [slot('BeforeAccountMenu')],
      beforeNav: [slot('BeforeNavSlot')],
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
      hooks: {
        beforeChange: [
          ({ data, originalDoc }) => {
            if (data.deletedAt && refused(originalDoc?.title)) {
              throw new APIError(`Fixture refuses to trash ${originalDoc.title}`, 400, null, true);
            }

            return data;
          },
        ],
        beforeDelete: [
          async ({ collection, id, req }) => {
            const doc = await req.frogbot.findByID({
              collection: collection.slug,
              id,
              req,
              trash: true,
            });

            if (refused(doc.title)) {
              throw new APIError(`Fixture refuses to delete ${doc.title}`, 400, null, true);
            }
          },
        ],
      },
      trash: true,
    },
    { slug: filesSlug, upload: true, fields: [] },
  ],
});

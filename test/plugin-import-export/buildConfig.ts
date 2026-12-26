import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { importExportPlugin } from '@frogbotai/plugin-import-export';
import type { CollectionConfig, FrogBotConfig } from 'frogbot';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import {
  appFile,
  brokenCompanyMessage,
  brokenCompanyName,
  companiesSlug,
  contactsSlug,
  exportHookFiles,
  exportNames,
  exportsDir,
  hiddenCompanyName,
  importReadFrogBots,
  importsDir,
  mediaSlug,
  notesHookCalls,
  notesSlug,
  tagsSlug,
  usersSlug,
} from './shared.js';

const Users: CollectionConfig = {
  slug: usersSlug,
  auth: true,
  access: openAccess,
  fields: [],
};

const Companies: CollectionConfig = {
  slug: companiesSlug,
  admin: { useAsTitle: 'name' },
  access: {
    ...openAccess,
    read: ({ req }) => Boolean(req.user) && { name: { not_equals: hiddenCompanyName } },
    create: ({ req }) => Boolean(req.user),
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      required: true,
      validate: (value: unknown) => value !== brokenCompanyName || brokenCompanyMessage,
    },
    { name: 'domain', type: 'text' },
  ],
};

const Tags: CollectionConfig = {
  slug: tagsSlug,
  admin: { useAsTitle: 'name' },
  access: openAccess,
  fields: [{ name: 'name', type: 'text', required: true }],
};

const Contacts: CollectionConfig = {
  slug: contactsSlug,
  access: openAccess,
  fields: [
    { name: 'name', type: 'text' },
    { name: 'email', type: 'email' },
    { name: 'first_name', type: 'text' },
    { name: 'company', type: 'relationship', relationTo: companiesSlug },
    { name: 'tags', type: 'relationship', relationTo: tagsSlug, hasMany: true },
    { name: 'details', type: 'group', fields: [{ name: 'city', type: 'text' }] },
  ],
};

const Notes: CollectionConfig = {
  slug: notesSlug,
  access: openAccess,
  fields: [
    { name: 'title', type: 'text' },
    { name: 'company', type: 'relationship', relationTo: companiesSlug },
  ],
};

const Media: CollectionConfig = {
  slug: mediaSlug,
  access: openAccess,
  upload: { staticDir: path.join(importsDir, 'media') },
  fields: [],
};

/** The suite's config; the AI suggestion suite adds an `ai` config. */
export function buildImportConfig({ ai }: Pick<FrogBotConfig, 'ai'> = {}) {
  return buildTestConfig({
    ...(ai && { ai }),
    admin: { user: usersSlug },
    collections: [Users, Companies, Tags, Contacts, Notes, Media],
    plugins: [
      importExportPlugin({
        collections: [
          { slug: companiesSlug },
          { slug: tagsSlug },
          { slug: contactsSlug },
          {
            slug: notesSlug,
            export: { disableJobsQueue: true },
            import: {
              disableJobsQueue: true,
              hooks: {
                before: ({ data }) => {
                  notesHookCalls.push(data);

                  return data;
                },
              },
            },
          },
        ],
        overrideExportCollection: ({ collection }) => ({
          ...collection,
          fields: [
            ...collection.fields,
            {
              name: 'note',
              type: 'text',
              validate: (_value: unknown, { data }: { data: { name?: string } }) =>
                data.name !== exportNames.invalid || 'This export is invalid.',
            },
          ],
          hooks: {
            ...collection.hooks,
            beforeOperation: [...(collection.hooks?.beforeOperation ?? []), ({ args }) => args],
            beforeChange: [
              async ({ data, req: { file } }) => {
                if (file) {
                  const text = file.tempFilePath ? await readFile(file.tempFilePath, 'utf8') : '';

                  exportHookFiles.push({ data: file.data.toString(), size: file.size, text });
                }

                if (data.name === exportNames.throwBeforeChange) throw new Error('No exports.');

                return data;
              },
            ],
            afterChange: [
              ...(collection.hooks?.afterChange ?? []),
              async ({ doc, req }) => {
                const { nestedUpload, nestedUploadThenThrow } = exportNames;

                if (![nestedUpload, nestedUploadThenThrow].includes(doc.name)) return;

                await req.frogbot.create({
                  collection: mediaSlug,
                  data: {},
                  file: {
                    data: Buffer.alloc(0),
                    mimetype: 'text/plain',
                    name: 'keep-me.txt',
                    size: 9,
                    tempFilePath: appFile,
                  },
                  overrideAccess: true,
                  req,
                } as never);

                if (doc.name === nestedUploadThenThrow) throw new Error('No exports.');
              },
            ],
          },
          upload: {
            ...(typeof collection.upload === 'object' && collection.upload),
            staticDir: exportsDir,
          },
        }),
        overrideImportCollection: ({ collection }) => ({
          ...collection,
          access: {
            ...collection.access,
            read: ({ req }) => {
              importReadFrogBots.push(req.frogbot);

              return Boolean(req.user) && { 'createdBy.value': { equals: req.user?.id } };
            },
          },
          upload: {
            ...(typeof collection.upload === 'object' && collection.upload),
            staticDir: importsDir,
          },
        }),
      }),
    ],
  });
}

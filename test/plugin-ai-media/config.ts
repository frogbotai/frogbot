import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { aiMediaPlugin, imageTools, mediaGallery, videoTools } from '@frogbotai/plugin-ai-media';
import type { CollectionConfig } from 'frogbot';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import { getCurrentDatabaseAdapter } from '../__helpers/shared/db/dbAdapters.js';
import { imagePort, mediaSlug, noMediaName, pdfSlug } from './shared.js';

const Users: CollectionConfig = {
  slug: 'users',
  auth: true,
  access: openAccess,
  fields: [{ name: 'name', type: 'text' }],
};

const Media: CollectionConfig = {
  slug: mediaSlug,
  upload: true,
  access: {
    create: ({ req }) => Boolean(req.user) && req.user?.name !== noMediaName,
    read: ({ req }) => (req.user ? { owner: { equals: req.user.id } } : false),
  },
  fields: [
    { name: 'owner', type: 'relationship', relationTo: 'users' },
    { name: 'alt', type: 'text' },
  ],
};

const PDFs: CollectionConfig = {
  slug: pdfSlug,
  upload: { mimeTypes: ['application/pdf'] },
  access: openAccess,
  fields: [],
};

export default await buildTestConfig({
  ...(getCurrentDatabaseAdapter() === 'sqlite'
    ? {
        db: sqliteAdapter({
          client: {
            url: process.env.SQLITE_URL || process.env.DATABASE_URL || 'file:./test-payload.db',
          },
          transactionOptions: {},
        }),
      }
    : {}),
  admin: { user: 'users' },
  collections: [Users, Media, PDFs],
  ai: {
    access: {
      generate: ({ req, model }) => {
        const key = (req.user as { apiKey?: { models?: string[] } } | null)?.apiKey;

        return !key?.models || key.models.includes(model);
      },
    },
    providers: {
      test: {
        type: 'openai-compatible',
        baseUrl: `http://127.0.0.1:${imagePort}/v1`,
        apiKey: 'test-key',
        models: [
          { id: 'chat', mode: 'chat' },
          { id: 'image', mode: 'image_generation' },
          { id: 'other-image', mode: 'image_generation' },
          { id: 'video', mode: 'video_generation' },
        ],
      },
    },
  },
  agents: [
    {
      slug: 'designer',
      model: 'test/chat',
      instructions: 'Make images.',
      access: () => true,
      tools: [...imageTools({ models: ['test/image'] })],
      artifacts: [mediaGallery],
    },
    {
      slug: 'filer',
      model: 'test/chat',
      instructions: 'Make images.',
      access: () => true,
      tools: [
        ...imageTools({
          models: ['test/image'],
          destination: {
            collection: mediaSlug,
            data: ({ req, input }) => ({ owner: req.user?.id, alt: input.alt }),
          },
        }),
      ],
    },
    {
      slug: 'director',
      model: 'test/chat',
      instructions: 'Make clips.',
      access: () => true,
      tools: [...videoTools({ models: ['test/video'] })],
    },
    {
      slug: 'editor',
      model: 'test/chat',
      instructions: 'Make clips.',
      access: () => true,
      tools: [
        ...videoTools({
          models: ['test/video'],
          destination: {
            collection: mediaSlug,
            data: ({ req, input }) => ({ owner: req.user?.id, alt: input.alt }),
          },
        }),
      ],
    },
    {
      slug: 'studio',
      model: 'test/chat',
      instructions: 'Make images, let the person pick one, then make a clip from it.',
      access: () => true,
      tools: [
        ...imageTools({
          models: ['test/image'],
          destination: {
            collection: mediaSlug,
            data: ({ req, input }) => ({ owner: req.user?.id, alt: input.alt }),
          },
        }),
        ...videoTools({
          models: ['test/video'],
          destination: {
            collection: mediaSlug,
            data: ({ req, input }) => ({ owner: req.user?.id, alt: input.alt }),
          },
        }),
      ],
      artifacts: [mediaGallery],
    },
  ],
  plugins: [aiMediaPlugin()],
});

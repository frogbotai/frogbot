import type { Access, CollectionConfig } from 'frogbot';

import type { CaptureStorage } from './types.js';

type CapturesCollectionProps = {
  slug: string;
  storage: CaptureStorage;
  access?: Access;
};

export function createCapturesCollection({
  slug,
  storage,
  access,
}: CapturesCollectionProps): CollectionConfig {
  const immutable = () => false;

  return {
    slug,
    versions: false,
    authorship: false,
    custom: { frogbot: { internal: true } },
    labels: { singular: 'AI Capture', plural: 'AI Captures' },
    timestamps: false,
    access: { create: immutable, update: immutable, delete: immutable, read: access },
    admin: {
      icon: 'database',
      useAsTitle: 'captureId',
      views: [
        {
          type: 'list',
          defaultFields: ['requestId', 'operation', 'model', 'status', 'requestedAt'],
        },
      ],
    },
    hooks: {
      beforeDelete: [
        async ({ id, req }) => {
          const { blobKey } = await req.frogbot.findByID({
            collection: slug,
            id,
            select: { blobKey: true },
            depth: 0,
            overrideAccess: true,
            req,
          });

          await storage.delete(blobKey as string);
        },
      ],
    },
    fields: [
      { name: 'captureId', type: 'text', required: true, unique: true, index: true },
      { name: 'requestId', type: 'text', required: true, index: true },
      { name: 'user', type: 'text', index: true },
      { name: 'apiKey', type: 'text', index: true },
      { name: 'operation', type: 'text', required: true, index: true },
      { name: 'model', type: 'text', required: true, index: true },
      { name: 'blobKey', type: 'text', required: true, unique: true },
      { name: 'sizeBytes', type: 'number', required: true },
      {
        name: 'status',
        type: 'select',
        required: true,
        options: ['success', 'error'],
        index: true,
      },
      { name: 'requestedAt', type: 'date', required: true, index: true },
      { name: 'completedAt', type: 'date', required: true },
    ],
  };
}

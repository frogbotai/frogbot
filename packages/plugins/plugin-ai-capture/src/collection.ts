import type {
  CollectionBeforeDeleteHook,
  CollectionConfig,
  CollectionOverrides,
  Field,
} from 'frogbot';
import { overrideFields } from 'frogbot/internal';

import type { CaptureStorage } from './types.js';

type CollectionOptions = {
  slug: string;
  overrides: CollectionOverrides;
  storage: CaptureStorage;
};

const immutable = () => false;

function defaultFields(): Field[] {
  return [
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
  ];
}

export function createCapturesCollection({
  slug,
  overrides: { fields, ...overrides },
  storage,
}: CollectionOptions): CollectionConfig {
  const deleteBlob: CollectionBeforeDeleteHook = async ({ id, req }) => {
    const { blobKey } = await req.frogbot.findByID({
      collection: slug,
      id,
      select: { blobKey: true },
      trash: true,
      depth: 0,
      overrideAccess: true,
      req,
    });

    await storage.delete(blobKey as string);
  };

  return {
    versions: false,
    authorship: false,
    labels: { singular: 'AI Capture', plural: 'AI Captures' },
    timestamps: false,
    ...overrides,
    slug,
    custom: { frogbot: { internal: true }, ...overrides.custom },
    access: { create: immutable, update: immutable, delete: immutable, ...overrides.access },
    admin: {
      icon: 'database',
      useAsTitle: 'captureId',
      views: [
        {
          type: 'list',
          defaultFields: ['requestId', 'operation', 'model', 'status', 'requestedAt'],
        },
      ],
      ...overrides.admin,
    },
    hooks: {
      ...overrides.hooks,
      beforeDelete: [...(overrides.hooks?.beforeDelete ?? []), deleteBlob],
    },
    fields: overrideFields({
      option: '[plugin-ai-capture] overrides',
      defaultFields: defaultFields(),
      fields,
    }),
  };
}

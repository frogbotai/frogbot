import { type Access, type CollectionConfig, type CollectionOverrides, type Field } from 'frogbot';
import { overrideFields } from 'frogbot/internal';

type CollectionOptions = {
  ipAddress: boolean;
  overrides: CollectionOverrides;
  userSlug: string;
};

export const defaultAuditSlug = 'audit-logs';

const loggedIn: Access = ({ req }) => Boolean(req.user);
const denied: Access = () => false;

function defaultFields(options: CollectionOptions): Field[] {
  return [
    { name: 'collection', type: 'text', required: true, index: true },
    {
      name: 'operation',
      type: 'select',
      required: true,
      options: ['create', 'update', 'delete'],
    },
    { name: 'documentId', type: 'text', required: true, index: true },
    { name: 'user', type: 'relationship', relationTo: options.userSlug, index: true },
    { name: 'apiKeyId', type: 'text', index: true },
    { name: 'changes', type: 'json', required: true },
    { name: 'snapshot', type: 'json' },
    { name: 'timestamp', type: 'date', required: true, index: true },
    ...(options.ipAddress
      ? ([
          { name: 'ip', type: 'text' },
          { name: 'userAgent', type: 'text' },
        ] satisfies Field[])
      : []),
  ];
}

export function createAuditLogCollection(options: CollectionOptions): CollectionConfig {
  const { fields, ...overrides } = options.overrides;

  return {
    versions: false,
    authorship: false,
    ...overrides,
    slug: overrides.slug ?? defaultAuditSlug,
    custom: { frogbot: { internal: true }, ...overrides.custom },
    admin: {
      icon: 'clock',
      views: [
        {
          type: 'list',
          defaultFields: ['timestamp', 'collection', 'operation', 'documentId', 'user'],
        },
      ],
      ...overrides.admin,
    },
    access: {
      read: loggedIn,
      create: denied,
      update: denied,
      delete: denied,
      ...overrides.access,
    },
    fields: overrideFields({
      option: '[plugin-audit-log] overrides',
      defaultFields: defaultFields(options),
      fields,
    }),
  };
}

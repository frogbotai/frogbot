import { lexicalEditor, MentionFeature } from '@frogbotai/richtext-lexical';
import type { Block, CollectionConfig, Field, FrogBotRequest } from 'frogbot';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import { record } from './probe.js';

export const fieldHookNames = [
  'beforeValidate',
  'beforeChange',
  'afterChange',
  'afterRead',
  'beforeDuplicate',
] as const;

function hooked(name: string): Field {
  return {
    name,
    type: 'text',
    hooks: {
      beforeValidate: [({ req, value }) => (record(`${name}.beforeValidate`, req), value)],
      beforeChange: [({ req, value }) => (record(`${name}.beforeChange`, req), value)],
      afterChange: [({ req, value }) => (record(`${name}.afterChange`, req), value)],
      afterRead: [({ req, value }) => (record(`${name}.afterRead`, req), value)],
      beforeDuplicate: [({ req, value }) => (record(`${name}.beforeDuplicate`, req), value)],
    },
  };
}

const sharedBlock: Block = {
  slug: 'shared',
  fields: [hooked('sharedBlock')],
};

export const nestedPaths = [
  'top',
  'inArray',
  'inBlock',
  'inGroup',
  'inNamedTab',
  'inUnnamedTab',
  'inRow',
  'inCollapsible',
  'deep',
  'sharedBlock',
] as const;

const Items: CollectionConfig = {
  slug: 'items',
  access: openAccess,
  fields: [
    hooked('top'),
    { name: 'list', type: 'array', fields: [hooked('inArray')] },
    {
      name: 'layout',
      type: 'blocks',
      blocks: [
        { slug: 'inline', fields: [hooked('inBlock')] },
        {
          slug: 'nest',
          fields: [
            {
              name: 'group',
              type: 'group',
              fields: [{ name: 'rows', type: 'array', fields: [hooked('deep')] }],
            },
          ],
        },
      ],
    },
    { name: 'refs', type: 'blocks', blocks: ['shared'] },
    { name: 'box', type: 'group', fields: [hooked('inGroup')] },
    {
      type: 'tabs',
      tabs: [
        { name: 'named', fields: [hooked('inNamedTab')] },
        { label: 'Unnamed', fields: [hooked('inUnnamedTab')] },
      ],
    },
    { type: 'row', fields: [hooked('inRow')] },
    { type: 'collapsible', label: 'More', fields: [hooked('inCollapsible')] },
  ],
};

const Holders: CollectionConfig = {
  slug: 'holders',
  access: openAccess,
  fields: [{ name: 'item', type: 'relationship', relationTo: 'items' }],
};

const Members: CollectionConfig = {
  slug: 'members',
  auth: true,
  access: openAccess,
  fields: [
    {
      name: 'probe',
      type: 'text',
      virtual: true,
      hooks: {
        afterRead: [({ req }) => (record('probe.afterRead', req), null)],
      },
    },
  ],
};

const Writers: CollectionConfig = {
  slug: 'writers',
  auth: true,
  access: openAccess,
  admin: { useAsTitle: 'name' },
  fields: [
    { name: 'name', type: 'text' },
    {
      name: 'bio',
      type: 'richText',
      editor: lexicalEditor({
        features: ({ defaultFeatures }) => [
          ...defaultFeatures,
          MentionFeature({ relationTo: 'writers' }),
        ],
      }),
    },
  ],
};

function probe(option: string) {
  return ({ req }: { req: FrogBotRequest }) => {
    record(option, req);

    return true;
  };
}

function probeField(prefix: string): Field {
  return {
    name: 'probed',
    type: 'relationship',
    relationTo: 'members',
    access: {
      create: probe(`${prefix}.access.create`),
      read: probe(`${prefix}.access.read`),
      update: probe(`${prefix}.access.update`),
    },
    defaultValue: ({ req }) => (record(`${prefix}.defaultValue`, req), undefined),
    filterOptions: ({ req }) => (record(`${prefix}.filterOptions`, req), true),
    validate: (_value, { req }) => (record(`${prefix}.validate`, req), true),
    hooks: {
      beforeValidate: [
        ({ req, value }) => (record(`${prefix}.hooks.beforeValidate[]`, req), value),
      ],
      beforeChange: [({ req, value }) => (record(`${prefix}.hooks.beforeChange[]`, req), value)],
      afterChange: [({ req, value }) => (record(`${prefix}.hooks.afterChange[]`, req), value)],
      afterRead: [({ req, value }) => (record(`${prefix}.hooks.afterRead[]`, req), value)],
      beforeDuplicate: [
        ({ req, value }) => (record(`${prefix}.hooks.beforeDuplicate[]`, req), value),
      ],
    },
  };
}

function slugField(prefix: string): Field {
  return {
    name: 'probedSlug',
    type: 'slug',
    slugify: ({ req, valueToSlugify }) => (
      record(`${prefix}.slugify`, req),
      String(valueToSlugify ?? '')
    ),
  };
}

const collectionHooks = [
  'beforeOperation',
  'beforeValidate',
  'beforeChange',
  'afterChange',
  'beforeRead',
  'afterRead',
  'beforeDelete',
  'afterDelete',
  'afterOperation',
  'beforeLogin',
  'afterLogin',
  'afterLogout',
  'afterMe',
  'afterRefresh',
  'afterError',
] as const;

function hookProbe(name: (typeof collectionHooks)[number]) {
  return ({ req }: { req: FrogBotRequest }) => {
    record(`Collection.hooks.${name}[]`, req);
  };
}

const Probes: CollectionConfig = {
  slug: 'probes',
  auth: {
    forgotPassword: {
      generateEmailHTML: ({ req }) => (
        record('Collection.auth.forgotPassword.generateEmailHTML', req),
        'html'
      ),
      generateEmailSubject: ({ req }) => (
        record('Collection.auth.forgotPassword.generateEmailSubject', req),
        'subject'
      ),
    },
    verify: {
      generateEmailHTML: ({ req }) => (
        record('Collection.auth.verify.generateEmailHTML', req),
        'html'
      ),
      generateEmailSubject: ({ req }) => (
        record('Collection.auth.verify.generateEmailSubject', req),
        'subject'
      ),
    },
    strategies: [
      {
        name: 'probe',
        authenticate: ({ req }) => (
          record('Collection.auth.strategies[].authenticate', req),
          { user: null }
        ),
      },
    ],
  },
  upload: {
    handlers: [(req) => (record('Collection.upload.handlers[]', req), undefined)],
  },
  access: {
    admin: probe('Collection.access.admin'),
    create: probe('Collection.access.create'),
    delete: probe('Collection.access.delete'),
    read: probe('Collection.access.read'),
    readVersions: probe('Collection.access.readVersions'),
    unlock: probe('Collection.access.unlock'),
    update: probe('Collection.access.update'),
    validate: probe('Collection.access.validate'),
  },
  admin: {
    formatDocURL: ({ req, defaultURL }) => (
      record('Collection.admin.formatDocURL', req),
      defaultURL
    ),
    livePreview: {
      url: ({ req }) => (record('Collection.admin.livePreview.url', req), '/preview'),
    },
    preview: (_doc, { req }) => (record('Collection.admin.preview', req), '/preview'),
  },
  hooks: {
    ...Object.fromEntries(collectionHooks.map((name) => [name, [hookProbe(name)]])),
    me: [({ args }) => record('Collection.hooks.me[]', args.req)],
    refresh: [({ args }) => record('Collection.hooks.refresh[]', args.req)],
  },
  select: ({ req, select }) => (record('Collection.select', req), select),
  fields: [probeField('Field'), slugField('Field')],
};

const schedule = [
  {
    cron: '0 0 1 1 *',
    queue: 'probe',
    hooks: {
      beforeSchedule: ({ req }: { req: FrogBotRequest }) => (
        record('Root.jobs.tasks[].schedule[].hooks.beforeSchedule', req),
        { input: {}, shouldSchedule: false }
      ),
      afterSchedule: ({ req }: { req: FrogBotRequest }) =>
        void record('Root.jobs.tasks[].schedule[].hooks.afterSchedule', req),
    },
  },
];

const baseAccessOperations = [
  'admin',
  'create',
  'delete',
  'read',
  'readVersions',
  'unlock',
  'update',
  'validate',
] as const;

export default await buildTestConfig({
  baseAccess: {
    collections: Object.fromEntries(
      baseAccessOperations.map((operation) => [
        operation,
        probe(`Root.baseAccess.collections.${operation}`),
      ]),
    ),
  },
  llmInstructions: { access: probe('Root.llmInstructions.access') },
  queryPresets: {
    access: {
      create: probe('Root.queryPresets.access.create'),
      delete: probe('Root.queryPresets.access.delete'),
      read: probe('Root.queryPresets.access.read'),
      update: probe('Root.queryPresets.access.update'),
    },
    constraints: {},
  },
  admin: {
    dashboard: {
      defaultLayout: ({ req }) => (record('Root.admin.dashboard.defaultLayout', req), []),
      widgets: [
        {
          slug: 'probe-widget',
          Component: './Widget.js#Widget',
          fields: [
            probeField('Root.admin.dashboard.widgets[].fields[].Field'),
            slugField('Root.admin.dashboard.widgets[].fields[].Field'),
          ],
        },
      ],
    },
    livePreview: {
      url: ({ req }) => (record('Root.admin.livePreview.url', req), '/preview'),
    },
  },
  blocks: [sharedBlock],
  collections: [Members, Items, Holders, Probes, Writers],
  endpoints: [
    {
      path: '/probe',
      method: 'get',
      handler: (req) => (record('Root.endpoints[].handler', req), Response.json({})),
    },
  ],
  hooks: {
    afterError: [({ req }) => void record('Root.hooks.afterError[]', req)],
  },
  jobs: {
    access: {
      cancel: probe('Root.jobs.access.cancel'),
      queue: probe('Root.jobs.access.queue'),
      run: probe('Root.jobs.access.run'),
    },
    processingOrder: ({ req }) => (record('Root.jobs.processingOrder', req), 'createdAt'),
    tasks: [
      {
        slug: 'probe-task',
        retries: {
          attempts: 0,
          shouldRestore: ({ req }) => (
            record('Root.jobs.tasks[].retries.shouldRestore', req),
            true
          ),
        },
        schedule,
        handler: ({ req }) => (record('Root.jobs.tasks[].handler', req), { output: {} }),
        onFail: ({ req }) => void record('Root.jobs.tasks[].onFail', req),
        onSuccess: ({ req }) => void record('Root.jobs.tasks[].onSuccess', req),
      },
    ],
    workflows: [
      {
        slug: 'probe-workflow',
        retries: {
          attempts: 0,
          shouldRestore: ({ req }) => (
            record('Root.jobs.workflows[].retries.shouldRestore', req),
            true
          ),
        },
        schedule: schedule.map((entry) => ({
          ...entry,
          hooks: {
            beforeSchedule: ({ req }: { req: FrogBotRequest }) => (
              record('Root.jobs.workflows[].schedule[].hooks.beforeSchedule', req),
              { input: {}, shouldSchedule: false }
            ),
            afterSchedule: ({ req }: { req: FrogBotRequest }) =>
              void record('Root.jobs.workflows[].schedule[].hooks.afterSchedule', req),
          },
        })),
        handler: ({ req }) => void record('Root.jobs.workflows[].handler', req),
      },
    ],
  },
  localization: {
    defaultLocale: 'en',
    locales: ['en'],
    filterAvailableLocales: ({ req, locales }) => (
      record('Root.localization.filterAvailableLocales', req),
      locales
    ),
  },
});

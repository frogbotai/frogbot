import type { CollectionConfig } from 'frogbot';

const own: NonNullable<CollectionConfig['access']>['read'] = ({ req }) =>
  req.user ? { createdBy: { equals: req.user.id } } : false;

/** A task an agent does on its own. Creating one hands it to the worker. */
export const Tasks: CollectionConfig = {
  slug: 'tasks',
  access: {
    create: ({ req }) => Boolean(req.user),
    delete: own,
    read: own,
    update: own,
  },
  admin: {
    icon: 'check-list',
    useAsTitle: 'title',
    panel: { properties: ['status', 'activity'] },
    views: [
      {
        type: 'board',
        groupBy: 'status',
        defaultFields: ['title', 'activity'],
        inlineAdd: false,
      },
      { type: 'list', defaultFields: ['title', 'status', 'activity'] },
    ],
  },
  defaultSort: '-createdAt',
  hooks: {
    beforeChange: [
      ({ data, operation, req }) =>
        operation === 'create' ? { ...data, createdBy: req.user?.id } : data,
    ],
    afterChange: [
      async ({ doc, operation, req }) => {
        if (operation !== 'create') return;

        await req.frogbot.jobs.queue({
          task: 'do-task',
          input: { taskId: String(doc.id) },
          overrideAccess: true,
          req,
        });
      },
    ],
  },
  fields: [
    { name: 'title', type: 'text', required: true },
    {
      name: 'prompt',
      type: 'textarea',
      label: 'What should the agent do?',
      required: true,
    },
    {
      name: 'openChat',
      type: 'ui',
      admin: { components: { Field: '/components/OpenChat#OpenChat' } },
    },
    {
      name: 'result',
      type: 'textarea',
      admin: { condition: (data) => Boolean(data?.result), readOnly: true },
    },
    {
      name: 'status',
      type: 'select',
      required: true,
      defaultValue: 'queued',
      options: [
        { label: 'Queued', value: 'queued', color: 'gray' },
        { label: 'Working', value: 'working', color: 'blue' },
        { label: 'Done', value: 'done', color: 'green' },
        { label: 'Failed', value: 'failed', color: 'red' },
      ],
      admin: { readOnly: true },
    },
    {
      name: 'activity',
      type: 'text',
      admin: { placeholder: 'Nothing yet', readOnly: true },
    },
    { name: 'chat', type: 'text', index: true, admin: { hidden: true } },
    {
      name: 'createdBy',
      type: 'relationship',
      relationTo: 'users',
      admin: { hidden: true },
    },
  ],
};

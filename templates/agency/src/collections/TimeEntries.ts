import type { CollectionConfig } from 'frogbot';
import { durationField } from 'frogbot';

import { relationId } from '../hooks/tasks';
import { dayOnly } from '../options';
import { billingFieldAccess, managerFieldAccess, timeAccess } from '../roles';

/**
 * One block of logged time. It has no money field: every column here can be totalled, and a rate
 * belongs on the invoice, which members can't read.
 */
export const TimeEntries: CollectionConfig = {
  slug: 'time-entries',
  labels: { singular: 'Time entry', plural: 'Time' },
  defaultSort: '-date',
  access: timeAccess,
  admin: {
    group: 'Billing',
    icon: 'clock',
    useAsTitle: 'description',
    panel: {
      properties: ['date', 'person', 'project', 'task', 'duration', 'billable'],
    },
    views: [
      {
        type: 'list',
        editable: true,
        groupBy: 'project',
        defaultFields: [
          'description',
          'date',
          'person',
          'task',
          'duration',
          'billable',
        ],
        summary: { description: 'count', duration: 'sum' },
      },
    ],
  },
  fields: [
    { name: 'description', type: 'text', required: true },
    {
      name: 'date',
      type: 'date',
      required: true,
      defaultValue: () => new Date().toISOString(),
      admin: dayOnly,
    },
    {
      name: 'person',
      type: 'relationship',
      relationTo: 'users',
      required: true,
      access: managerFieldAccess,
      defaultValue: ({ user }) => user?.id,
    },
    {
      name: 'project',
      type: 'relationship',
      relationTo: 'projects',
      required: true,
    },
    {
      name: 'task',
      type: 'relationship',
      relationTo: 'tasks',
      admin: { placeholder: 'No task' },
      filterOptions: ({ data }) => {
        const project = relationId(data?.project);

        return project ? { project: { equals: project } } : true;
      },
    },
    durationField({ name: 'duration', format: 'h:mm', required: true }),
    { name: 'billable', type: 'checkbox', defaultValue: true },
    {
      name: 'invoice',
      type: 'relationship',
      relationTo: 'invoices',
      access: billingFieldAccess,
      admin: { placeholder: 'Not billed' },
    },
  ],
};

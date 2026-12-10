import type { CollectionConfig } from 'frogbot';
import { moneyField } from 'frogbot';

import { dayOnly, healthOptions } from '../options';
import { teamAccess } from '../roles';

/** A client engagement. Its key prefixes every task's key, such as WEB in WEB-12. */
export const Projects: CollectionConfig = {
  slug: 'projects',
  access: teamAccess,
  trash: true,
  search: {
    content: { lexical: { fields: ['name', 'key', 'description'] } },
  },
  admin: {
    group: 'Work',
    icon: 'briefcase',
    useAsTitle: 'name',
    useAsThumbnail: 'cover',
    panel: {
      properties: [
        'client',
        'status',
        'health',
        'lead',
        'startDate',
        'endDate',
        'budget',
      ],
    },
    views: [
      {
        type: 'gallery',
        defaultFields: ['client', 'status', 'health', 'lead'],
      },
      {
        type: 'list',
        editable: true,
        defaultFields: [
          'name',
          'key',
          'client',
          'status',
          'health',
          'lead',
          'endDate',
          'budget',
        ],
        summary: { name: 'count', budget: 'sum' },
      },
      {
        type: 'board',
        groupBy: 'status',
        useAsThumbnail: false,
        defaultFields: ['name', 'client', 'health', 'lead'],
      },
      {
        type: 'timeline',
        start: 'startDate',
        end: 'endDate',
        groupBy: 'client',
        color: 'health',
        modes: ['week', 'month', 'quarter'],
        defaultMode: 'quarter',
        defaultFields: ['status', 'lead'],
      },
    ],
  },
  fields: [
    { name: 'name', type: 'text', required: true },
    {
      name: 'key',
      type: 'text',
      required: true,
      unique: true,
      validate: (value: unknown) =>
        typeof value === 'string' && /^[A-Z]{2,5}$/.test(value)
          ? true
          : 'Use 2 to 5 capital letters, such as WEB.',
      admin: {
        description: 'The prefix for task keys, such as WEB in WEB-12.',
      },
    },
    {
      name: 'client',
      type: 'relationship',
      relationTo: 'clients',
      required: true,
    },
    {
      name: 'status',
      type: 'select',
      defaultValue: 'planned',
      options: [
        { label: 'Planned', value: 'planned', color: 'gray' },
        { label: 'Active', value: 'active', color: 'blue' },
        { label: 'On hold', value: 'on-hold', color: 'yellow' },
        { label: 'Done', value: 'done', color: 'green' },
      ],
    },
    {
      name: 'health',
      type: 'select',
      defaultValue: 'on-track',
      options: healthOptions,
    },
    {
      name: 'lead',
      type: 'relationship',
      relationTo: 'users',
      admin: { placeholder: 'No lead' },
    },
    {
      name: 'members',
      type: 'relationship',
      relationTo: 'users',
      hasMany: true,
    },
    {
      name: 'startDate',
      type: 'date',
      admin: { ...dayOnly, placeholder: 'No start date' },
    },
    {
      name: 'endDate',
      type: 'date',
      admin: { ...dayOnly, placeholder: 'No end date' },
    },
    moneyField({ name: 'budget', currency: 'USD' }),
    { name: 'cover', type: 'upload', relationTo: 'media' },
    { name: 'description', type: 'textarea' },
    {
      name: 'tasks',
      type: 'join',
      collection: 'tasks',
      on: 'project',
      defaultSort: 'dueDate',
    },
    {
      name: 'updates',
      type: 'join',
      collection: 'updates',
      on: 'project',
      defaultSort: '-createdAt',
    },
    {
      name: 'time',
      type: 'join',
      collection: 'time-entries',
      on: 'project',
      defaultSort: '-date',
    },
    {
      name: 'invoices',
      type: 'join',
      collection: 'invoices',
      on: 'project',
      defaultSort: '-issueDate',
    },
  ],
};

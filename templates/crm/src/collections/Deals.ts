import { activityField } from '@frogbotai/plugin-audit-log';
import { commentsField } from '@frogbotai/plugin-comments';
import { mentionedInField } from '@frogbotai/plugin-mentions';
import type { CollectionConfig } from 'frogbot';
import { moneyField } from 'frogbot';

import { reassignAccess, recordAccess } from '../roles';

export const Deals: CollectionConfig = {
  slug: 'deals',
  access: recordAccess('owner'),
  trash: true,
  admin: {
    icon: 'hand-coins',
    useAsTitle: 'name',
    views: [
      {
        type: 'list',
        defaultFields: [
          'name',
          'company',
          'stage',
          'amount',
          'closeDate',
          'owner',
        ],
        editable: true,
        groupBy: 'stage',
        summary: { name: 'count', amount: 'sum' },
      },
      {
        type: 'board',
        groupBy: 'stage',
        defaultFields: ['name', 'company', 'amount', 'closeDate'],
        components: {
          ColumnHeader: '/components/PipelineHeader#PipelineHeader',
        },
      },
    ],
  },
  fields: [
    { name: 'name', type: 'text', required: true },
    { name: 'company', type: 'relationship', relationTo: 'companies' },
    { name: 'contact', type: 'relationship', relationTo: 'contacts' },
    {
      name: 'stage',
      type: 'select',
      defaultValue: 'lead',
      options: [
        { label: 'Lead', value: 'lead', color: 'gray' },
        { label: 'Qualified', value: 'qualified', color: 'blue' },
        { label: 'Proposal', value: 'proposal', color: 'purple' },
        { label: 'Negotiation', value: 'negotiation', color: 'yellow' },
        { label: 'Won', value: 'won', color: 'green' },
        { label: 'Lost', value: 'lost', color: 'red' },
      ],
    },
    moneyField({ name: 'amount', currency: 'USD' }),
    {
      name: 'closeDate',
      type: 'date',
      admin: {
        date: { pickerAppearance: 'dayOnly' },
      },
    },
    {
      name: 'owner',
      type: 'relationship',
      relationTo: 'users',
      access: reassignAccess,
    },
    { name: 'notes', type: 'richText' },
    mentionedInField({ admin: { position: 'sidebar' } }),
    {
      type: 'tabs',
      admin: { className: 'fb-pill-tabs' },
      tabs: [
        { label: 'Comments', fields: [commentsField()] },
        { label: 'Activity', fields: [activityField()] },
      ],
    },
  ],
};

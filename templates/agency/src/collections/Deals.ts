import { activityField } from '@frogbotai/plugin-audit-log';
import { commentsField } from '@frogbotai/plugin-comments';
import type { CollectionConfig } from 'frogbot';
import { moneyField, percentField } from 'frogbot';

import { dayOnly } from '../options';
import { moneyAccess } from '../roles';

/** A sale in progress. Only admins and managers see deals. */
export const Deals: CollectionConfig = {
  slug: 'deals',
  access: moneyAccess,
  trash: true,
  admin: {
    group: 'Clients',
    icon: 'coins',
    useAsTitle: 'name',
    panel: {
      properties: [
        'client',
        'contact',
        'stage',
        'amount',
        'probability',
        'closeDate',
        'owner',
      ],
    },
    views: [
      {
        type: 'board',
        groupBy: 'stage',
        collapsed: ['lost'],
        defaultFields: [
          'name',
          'client',
          'amount',
          'probability',
          'closeDate',
          'owner',
        ],
        components: {
          Card: '/components/DealCard#DealCard',
          ColumnHeader: '/components/AmountHeader#AmountHeader',
        },
      },
      {
        type: 'list',
        editable: true,
        groupBy: 'stage',
        defaultFields: [
          'name',
          'client',
          'stage',
          'amount',
          'probability',
          'closeDate',
          'owner',
        ],
        summary: { name: 'count', amount: 'sum' },
      },
    ],
  },
  fields: [
    { name: 'name', type: 'text', required: true },
    {
      name: 'client',
      type: 'relationship',
      relationTo: 'clients',
      required: true,
    },
    {
      name: 'contact',
      type: 'relationship',
      relationTo: 'contacts',
      admin: { placeholder: 'No contact' },
      filterOptions: ({ data }) =>
        data?.client ? { client: { equals: data.client } } : true,
    },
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
    moneyField({ name: 'amount', currency: 'USD', precision: 0 }),
    percentField({ name: 'probability' }),
    { name: 'closeDate', type: 'date', admin: dayOnly },
    {
      name: 'owner',
      type: 'relationship',
      relationTo: 'users',
      admin: { placeholder: 'No owner' },
    },
    { name: 'notes', type: 'textarea' },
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

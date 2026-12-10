import type { CollectionConfig } from 'frogbot';
import { autonumberField, moneyField, urlField } from 'frogbot';

import { invoiceReference, invoiceTotal } from '../hooks/invoices';
import { keepPayLink } from '../launch/stripe';
import { dayOnly } from '../options';
import { moneyAccess } from '../roles';

/** A bill to a client. Only admins and managers see invoices. */
export const Invoices: CollectionConfig = {
  slug: 'invoices',
  defaultSort: '-issueDate',
  access: moneyAccess,
  trash: true,
  hooks: { beforeChange: [keepPayLink] },
  admin: {
    group: 'Billing',
    icon: 'receipt',
    useAsTitle: 'reference',
    panel: {
      properties: [
        'client',
        'project',
        'status',
        'issueDate',
        'dueDate',
        'total',
        'payUrl',
        'paidAt',
      ],
    },
    views: [
      {
        type: 'list',
        groupBy: 'status',
        defaultFields: [
          'reference',
          'client',
          'project',
          'issueDate',
          'dueDate',
          'total',
        ],
        summary: { reference: 'count', total: 'sum' },
      },
      {
        type: 'board',
        groupBy: 'status',
        defaultFields: ['reference', 'client', 'total', 'dueDate'],
        components: {
          ColumnHeader: '/components/InvoiceTotalHeader#InvoiceTotalHeader',
        },
      },
      {
        type: 'custom',
        slug: 'revenue',
        label: 'Revenue',
        icon: 'chart-bar',
        component: '/components/revenue/RevenueView#RevenueView',
      },
    ],
  },
  fields: [
    autonumberField({
      name: 'number',
      admin: { hidden: true },
      hooks: { beforeChange: [invoiceReference] },
    }),
    {
      name: 'reference',
      type: 'text',
      admin: { readOnly: true, placeholder: 'Set when saved' },
    },
    {
      name: 'client',
      type: 'relationship',
      relationTo: 'clients',
      required: true,
    },
    {
      name: 'project',
      type: 'relationship',
      relationTo: 'projects',
      admin: { placeholder: 'No project' },
      filterOptions: ({ data }) =>
        data?.client ? { client: { equals: data.client } } : true,
    },
    {
      name: 'status',
      type: 'select',
      defaultValue: 'draft',
      hooks: { beforeDuplicate: [() => 'draft'] },
      options: [
        { label: 'Draft', value: 'draft', color: 'gray' },
        { label: 'Sent', value: 'sent', color: 'blue' },
        { label: 'Paid', value: 'paid', color: 'green' },
        { label: 'Overdue', value: 'overdue', color: 'red' },
        { label: 'Void', value: 'void', color: 'gray' },
      ],
    },
    { name: 'issueDate', type: 'date', admin: dayOnly },
    { name: 'dueDate', type: 'date', admin: dayOnly },
    {
      name: 'lines',
      type: 'array',
      labels: { singular: 'Line', plural: 'Lines' },
      fields: [
        { name: 'description', type: 'text', required: true },
        { name: 'hours', type: 'number', min: 0 },
        moneyField({ name: 'rate', currency: 'USD' }),
      ],
    },
    moneyField({
      name: 'total',
      currency: 'USD',
      admin: {
        readOnly: true,
        description: 'The sum of the lines, hours times rate.',
      },
      hooks: { beforeChange: [invoiceTotal] },
    }),
    urlField({
      name: 'payUrl',
      label: 'Pay link',
      admin: {
        readOnly: true,
        description:
          'The Stripe link the client pays with, made when the invoice is sent.',
        condition: (data) => Boolean(data?.payUrl),
      },
    }),
    { name: 'stripePaymentLinkId', type: 'text', admin: { hidden: true } },
    {
      name: 'paidAt',
      type: 'date',
      label: 'Paid on',
      admin: dayOnly,
      hooks: { beforeDuplicate: [() => null] },
    },
    { name: 'notes', type: 'textarea' },
  ],
};

import type { CollectionConfig } from 'frogbot';
import {
  colorField,
  moneyField,
  phoneField,
  ratingField,
  urlField,
} from 'frogbot';

import { dayOnly } from '../options';
import { billingFieldAccess, teamAccess } from '../roles';

const hourlyRate = moneyField({ name: 'hourlyRate', currency: 'USD', min: 0 });

/** A company the studio works for, with everything that hangs off it on its page. */
export const Clients: CollectionConfig = {
  slug: 'clients',
  access: teamAccess,
  trash: true,
  search: {
    content: { lexical: { fields: ['name', 'industry', 'notes'] } },
  },
  admin: {
    group: 'Clients',
    icon: 'building',
    useAsTitle: 'name',
    useAsThumbnail: 'logo',
    panel: {
      properties: [
        'lifecycle',
        'industry',
        'website',
        'owner',
        'rating',
        'since',
      ],
    },
    views: [
      {
        type: 'list',
        defaultFields: [
          'name',
          'lifecycle',
          'industry',
          'owner',
          'rating',
          'since',
        ],
      },
      {
        type: 'gallery',
        label: 'Logos',
        thumbnailFit: 'contain',
        defaultFields: ['lifecycle', 'industry'],
      },
      {
        type: 'board',
        groupBy: 'lifecycle',
        useAsThumbnail: false,
        defaultFields: ['name', 'industry', 'owner'],
      },
    ],
  },
  fields: [
    { name: 'name', type: 'text', required: true },
    { name: 'logo', type: 'upload', relationTo: 'media' },
    {
      name: 'lifecycle',
      type: 'select',
      defaultValue: 'lead',
      options: [
        { label: 'Lead', value: 'lead', color: 'gray' },
        { label: 'Active', value: 'active', color: 'green' },
        { label: 'Paused', value: 'paused', color: 'yellow' },
        { label: 'Past', value: 'past', color: 'purple' },
      ],
    },
    { name: 'industry', type: 'text' },
    urlField({ name: 'website' }),
    {
      name: 'owner',
      type: 'relationship',
      relationTo: 'users',
      admin: { placeholder: 'No owner' },
    },
    ratingField({ name: 'rating' }),
    {
      name: 'since',
      type: 'date',
      label: 'Client since',
      admin: dayOnly,
    },
    { name: 'billingEmail', type: 'email' },
    phoneField({ name: 'phone' }),
    colorField({ name: 'brandColor' }),
    { name: 'street', type: 'text' },
    { name: 'city', type: 'text' },
    { name: 'region', type: 'text' },
    { name: 'postalCode', type: 'text' },
    { name: 'country', type: 'text' },
    { name: 'taxId', type: 'text', label: 'Tax ID' },
    {
      name: 'paymentTerms',
      type: 'select',
      defaultValue: 'net-30',
      options: [
        { label: 'Due on receipt', value: 'on-receipt' },
        { label: 'Net 15', value: 'net-15' },
        { label: 'Net 30', value: 'net-30' },
        { label: 'Net 60', value: 'net-60' },
      ],
    },
    {
      ...hourlyRate,
      access: billingFieldAccess,
      admin: {
        ...hourlyRate.admin,
        description:
          'What the studio bills per hour. The assistant drafts invoices at this rate.',
      },
    },
    { name: 'notes', type: 'textarea' },
    { name: 'contacts', type: 'join', collection: 'contacts', on: 'client' },
    { name: 'deals', type: 'join', collection: 'deals', on: 'client' },
    { name: 'projects', type: 'join', collection: 'projects', on: 'client' },
    {
      name: 'invoices',
      type: 'join',
      collection: 'invoices',
      on: 'client',
      defaultSort: '-issueDate',
    },
    {
      name: 'meetings',
      type: 'join',
      collection: 'meetings',
      on: 'client',
      defaultSort: '-start',
    },
  ],
};

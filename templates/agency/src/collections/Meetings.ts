import type { CollectionConfig } from 'frogbot';
import { urlField } from 'frogbot';

import { dayAndTime } from '../options';
import { teamAccess } from '../roles';

/** A client call, internal meeting, workshop or review. No trash: deleting asks, then is final. */
export const Meetings: CollectionConfig = {
  slug: 'meetings',
  defaultSort: 'start',
  access: teamAccess,
  admin: {
    group: 'Work',
    icon: 'calendar',
    useAsTitle: 'title',
    panel: {
      properties: [
        'type',
        'start',
        'end',
        'client',
        'project',
        'attendees',
        'contacts',
      ],
    },
    views: [
      {
        type: 'calendar',
        start: 'start',
        end: 'end',
        color: 'type',
        defaultMode: 'week',
        workHours: { start: 9, end: 18 },
        defaultFields: ['client'],
      },
      {
        type: 'list',
        defaultFields: ['title', 'type', 'start', 'end', 'client', 'project'],
      },
    ],
  },
  fields: [
    { name: 'title', type: 'text', required: true },
    {
      name: 'type',
      type: 'select',
      defaultValue: 'client-call',
      options: [
        { label: 'Client call', value: 'client-call', color: 'blue' },
        { label: 'Internal', value: 'internal', color: 'gray' },
        { label: 'Workshop', value: 'workshop', color: 'purple' },
        { label: 'Review', value: 'review', color: 'green' },
      ],
    },
    { name: 'start', type: 'date', required: true, admin: dayAndTime },
    { name: 'end', type: 'date', admin: dayAndTime },
    {
      name: 'client',
      type: 'relationship',
      relationTo: 'clients',
      admin: { placeholder: 'No client' },
    },
    {
      name: 'project',
      type: 'relationship',
      relationTo: 'projects',
      admin: { placeholder: 'No project' },
    },
    {
      name: 'attendees',
      type: 'relationship',
      relationTo: 'users',
      hasMany: true,
    },
    {
      name: 'contacts',
      type: 'relationship',
      relationTo: 'contacts',
      hasMany: true,
    },
    { name: 'location', type: 'text' },
    urlField({ name: 'link' }),
    { name: 'notes', type: 'textarea' },
  ],
};

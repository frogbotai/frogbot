import { activityField } from '@frogbotai/plugin-audit-log';
import type { CollectionConfig } from 'frogbot';

const admin = { group: 'Panel lab', useAsTitle: 'title' } as const;

/** No record panel: rows open the edit page, and `?record=` redirects to it. */
export const Notes: CollectionConfig = {
  slug: 'notes',
  admin: { ...admin, panel: false },
  fields: [{ name: 'title', type: 'text', required: true }],
};

/**
 * Drafts autosave, with the panel's actions, beforeFields, afterFields and a text-only footer. A
 * read-only sidebar group renders before afterFields.
 */
export const Journal: CollectionConfig = {
  slug: 'journal',
  admin: {
    ...admin,
    components: {
      panel: {
        actions: ['/components/PanelSlots#PanelAction'],
        afterFields: ['/components/PanelSlots#AfterFields'],
        beforeFields: ['/components/PanelServerSlots#BeforeFields'],
        footer: ['/components/PanelSlots#TextFooter'],
      },
    },
  },
  versions: { drafts: { autosave: { interval: 100 } } },
  fields: [
    { name: 'title', type: 'text' },
    { name: 'mood', type: 'text', admin: { position: 'sidebar' } },
    {
      name: 'weather',
      type: 'group',
      admin: { position: 'sidebar', readOnly: true },
      fields: [{ name: 'sky', type: 'text' }],
    },
  ],
};

/** Drafts autosave with its own `edit.PublishButton`: a review flow in Publish's place. */
export const Reviews: CollectionConfig = {
  slug: 'reviews',
  admin: {
    ...admin,
    components: { edit: { PublishButton: '/components/ReviewButton#ReviewButton' } },
  },
  versions: { drafts: { autosave: { interval: 100 } } },
  fields: [
    { name: 'title', type: 'text' },
    {
      name: 'review',
      type: 'select',
      defaultValue: 'draft',
      options: ['draft', 'in-review', 'approved'],
      admin: { position: 'sidebar' },
    },
  ],
};

/**
 * Drafts without autosave: Save draft and Publish, and Mark complete saving a draft. A read-only
 * sidebar group renders whole beside the sidebar property.
 */
export const Briefs: CollectionConfig = {
  slug: 'briefs',
  admin: { ...admin, useAsDone: 'done' },
  versions: { drafts: true },
  fields: [
    { name: 'title', type: 'text' },
    { name: 'done', type: 'checkbox' },
    { name: 'owner', type: 'text', admin: { position: 'sidebar' } },
    {
      name: 'compliance',
      type: 'group',
      admin: {
        description: 'Checked by legal before release.',
        position: 'sidebar',
        readOnly: true,
      },
      fields: [
        { name: 'approved', type: 'checkbox' },
        { name: 'reviewer', type: 'text' },
      ],
    },
  ],
};

/** The panel's header replaced. */
export const Memos: CollectionConfig = {
  slug: 'memos',
  admin: { ...admin, components: { panel: { Header: '/components/PanelSlots#PanelHeader' } } },
  fields: [{ name: 'title', type: 'text', required: true }],
};

/** The whole panel replaced by a server component. */
export const Cards: CollectionConfig = {
  slug: 'cards',
  admin: {
    ...admin,
    components: { panel: { Component: '/components/PanelServerSlots#WholePanel' } },
  },
  fields: [{ name: 'title', type: 'text', required: true }],
};

/** Save without autosave, a pinned footer, and a pill tabs field with a required field and activity. */
export const Tickets: CollectionConfig = {
  slug: 'tickets',
  admin: {
    ...admin,
    components: { panel: { footer: ['/components/PanelSlots#PanelFooter'] } },
  },
  fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'status', type: 'text', admin: { position: 'sidebar' } },
    { name: 'notes', type: 'textarea' },
    {
      type: 'tabs',
      admin: { className: 'fb-pill-tabs' },
      tabs: [
        { label: 'Details', fields: [{ name: 'summary', type: 'text', required: true }] },
        { label: 'Activity', fields: [activityField()] },
      ],
    },
  ],
};

/** No `useAsTitle`, and a footer component that renders nothing. */
export const Scraps: CollectionConfig = {
  slug: 'scraps',
  admin: {
    group: 'Panel lab',
    components: { panel: { footer: ['/components/PanelSlots#EmptyFooter'] } },
  },
  fields: [
    { name: 'title', type: 'text' },
    { name: 'notes', type: 'textarea' },
  ],
};

/**
 * `useAsDone`, flat property values, colored `stage` and `label` selects as auto rows, subtasks as a same-collection join opened in the panel, and
 * a long notes field to scroll.
 */
export const Todos: CollectionConfig = {
  slug: 'todos',
  admin: {
    ...admin,
    useAsDone: 'done',
    panel: { properties: ['priority', 'due', 'owner', 'estimate'] },
  },
  fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'done', type: 'checkbox' },
    {
      name: 'priority',
      type: 'select',
      options: ['low', 'medium', 'high'],
    },
    {
      name: 'stage',
      type: 'select',
      required: true,
      defaultValue: 'todo',
      options: [
        { label: 'To do', value: 'todo', color: 'gray' },
        { label: 'In progress', value: 'in-progress', color: 'blue' },
        { label: 'In review', value: 'in-review', color: 'purple' },
        { label: 'Done', value: 'done', color: 'green' },
      ],
    },
    {
      name: 'label',
      type: 'select',
      options: [
        { label: 'Bug', value: 'bug', color: 'red' },
        { label: 'Feature', value: 'feature', color: 'blue' },
      ],
    },
    { name: 'due', type: 'date' },
    { name: 'owner', type: 'relationship', relationTo: 'users' },
    { name: 'estimate', type: 'number', min: 0 },
    { name: 'parent', type: 'relationship', relationTo: 'todos' },
    { name: 'subtasks', type: 'join', collection: 'todos', defaultSort: 'createdAt', on: 'parent' },
    { name: 'notes', type: 'textarea' },
  ],
};

/**
 * Thirteen short fields as auto rows (eight, then "Show 5 more fields"), a group's field among
 * them, a calendar range of two date-and-time fields, long fields as sections, a field
 * `panel.hidden` keeps to the edit page, and a field in tabs.
 */
export const Contacts: CollectionConfig = {
  slug: 'contacts',
  admin: {
    ...admin,
    panel: { hidden: ['internalNotes'] },
    views: [{ type: 'list' }, { type: 'calendar', start: 'followUp', end: 'closeBy' }],
  },
  fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'email', type: 'email' },
    { name: 'company', type: 'text' },
    { name: 'score', type: 'number' },
    { name: 'active', type: 'checkbox' },
    {
      name: 'stage',
      type: 'select',
      options: [
        { label: 'Lead', value: 'lead', color: 'yellow' },
        { label: 'Customer', value: 'customer', color: 'green' },
      ],
    },
    { name: 'source', type: 'radio', options: ['web', 'referral'] },
    { name: 'owner', type: 'relationship', relationTo: 'users' },
    {
      name: 'followUp',
      type: 'date',
      admin: { date: { pickerAppearance: 'dayAndTime', timeIntervals: 30 } },
    },
    {
      name: 'closeBy',
      type: 'date',
      admin: { date: { pickerAppearance: 'dayAndTime', timeIntervals: 30 } },
    },
    { name: 'city', type: 'text' },
    { name: 'country', type: 'text' },
    { name: 'address', type: 'group', fields: [{ name: 'street', type: 'text' }] },
    {
      name: 'aVeryLongLabelForThisFieldNameHere',
      type: 'text',
      label: 'A very long label for this field',
    },
    { name: 'bio', type: 'textarea' },
    { name: 'internalNotes', type: 'text' },
    { type: 'tabs', tabs: [{ label: 'More', fields: [{ name: 'nickname', type: 'text' }] }] },
  ],
};

/**
 * Rows whose fields have a description, beside plain ones of every kind the panel draws (an option
 * pill, a date, a person), to line labels and values up.
 */
export const FieldNotes: CollectionConfig = {
  slug: 'field-notes',
  admin,
  fields: [
    { name: 'title', type: 'text', required: true },
    {
      name: 'page',
      type: 'text',
      admin: { description: 'The page this note belongs to, as its path.' },
    },
    {
      name: 'canMintKeys',
      type: 'checkbox',
      label: 'Can mint keys',
      admin: { description: 'Lets this key create other keys, up to its own access.' },
    },
    {
      name: 'mintedBy',
      type: 'relationship',
      relationTo: 'field-notes',
      label: 'Minted By',
      admin: { description: 'The note that minted this one.', readOnly: true },
    },
    { name: 'section', type: 'text' },
    {
      name: 'stage',
      type: 'select',
      options: [{ label: 'Draft', value: 'draft', color: 'gray' }],
    },
    { name: 'due', type: 'date' },
    { name: 'owner', type: 'relationship', relationTo: 'users' },
  ],
};

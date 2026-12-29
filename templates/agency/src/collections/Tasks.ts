import { activityField } from '@frogbotai/plugin-audit-log';
import { commentsField } from '@frogbotai/plugin-comments';
import type { CollectionConfig, Where } from 'frogbot';
import { autonumberField, autonumberKeyField, durationField } from 'frogbot';

import { notifyAssignee } from '../hooks/rules';
import { followParent, moveSubtasks, relationId } from '../hooks/tasks';
import { dayOnly } from '../options';
import { teamAccess } from '../roles';

/**
 * The tasks a task can sit under: another task in its project. A newly picked parent must be one
 * of them and not in the trash; a parent the task already has stays valid while it is in the
 * trash, so restoring it brings its subtasks back.
 */
const parentOptions = ({
  data,
  id,
}: {
  data?: Record<string, unknown>;
  id?: number | string;
}): true | Where => {
  const project = relationId(data?.project);
  const and: Where[] = [];

  if (id !== undefined) and.push({ id: { not_equals: id } });
  if (project) and.push({ project: { equals: project } });

  return and.length > 0 ? { and } : true;
};

/** A piece of work on a project, with subtasks, attachments, comments and activity. */
export const Tasks: CollectionConfig = {
  slug: 'tasks',
  access: teamAccess,
  trash: true,
  search: {
    content: { lexical: { fields: ['title', 'description', 'key'] } },
  },
  admin: {
    group: 'Work',
    icon: 'check-list',
    useAsTitle: 'title',
    useAsDone: 'completed',
    panel: {
      properties: [
        'assignee',
        'startDate',
        'dueDate',
        'project',
        'status',
        'priority',
        'estimate',
      ],
    },
    components: {
      panel: { footer: ['@frogbotai/plugin-comments/rsc#CommentBoxFooter'] },
    },
    views: [
      {
        type: 'list',
        editable: true,
        groupBy: 'status',
        color: 'priority',
        defaultFields: [
          'key',
          'title',
          'project',
          'assignee',
          'priority',
          'dueDate',
          'estimate',
        ],
        summary: { title: 'count', estimate: 'sum' },
      },
      {
        type: 'board',
        slug: 'board',
        groupBy: 'status',
        collapsed: ['done'],
        color: 'priority',
        defaultFields: ['key', 'title', 'assignee', 'dueDate', 'priority'],
      },
      {
        type: 'board',
        slug: 'people',
        label: 'People',
        icon: 'people',
        groupBy: 'assignee',
        color: 'priority',
        defaultFields: ['key', 'title', 'status', 'dueDate'],
      },
      {
        type: 'timeline',
        start: 'startDate',
        end: 'dueDate',
        groupBy: 'project',
        color: 'status',
        defaultFields: ['assignee', 'status'],
      },
      {
        type: 'calendar',
        start: 'startDate',
        end: 'dueDate',
        color: 'status',
        defaultMode: 'month',
        defaultFields: ['assignee'],
      },
    ],
  },
  hooks: {
    beforeValidate: [followParent],
    afterChange: [moveSubtasks, notifyAssignee],
  },
  fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'completed', type: 'checkbox', defaultValue: false },
    {
      name: 'project',
      type: 'relationship',
      relationTo: 'projects',
      required: true,
      admin: {
        allowEdit: false,
        condition: (data) => !data?.parent,
        placeholder: 'No project',
      },
    },
    {
      name: 'status',
      type: 'select',
      defaultValue: 'todo',
      options: [
        { label: 'Backlog', value: 'backlog', color: 'gray' },
        { label: 'To do', value: 'todo', color: 'blue' },
        { label: 'In progress', value: 'in-progress', color: 'yellow' },
        { label: 'In review', value: 'in-review', color: 'purple' },
        { label: 'Done', value: 'done', color: 'green' },
      ],
    },
    {
      name: 'priority',
      type: 'select',
      options: [
        { label: 'Low', value: 'low', color: 'gray' },
        { label: 'Medium', value: 'medium', color: 'blue' },
        { label: 'High', value: 'high', color: 'yellow' },
        { label: 'Urgent', value: 'urgent', color: 'red' },
      ],
      admin: {
        description:
          'How soon this needs doing compared with the rest of the project.',
        descriptionAppearance: 'tooltip',
        placeholder: 'No priority',
      },
    },
    {
      name: 'assignee',
      type: 'relationship',
      relationTo: 'users',
      admin: { allowEdit: false, placeholder: 'No assignee' },
    },
    {
      name: 'dueDate',
      type: 'date',
      admin: {
        ...dayOnly,
        description:
          'The day the client expects it. Leave empty when there is no deadline.',
        descriptionAppearance: 'tooltip',
        placeholder: 'No due date',
      },
    },
    durationField({
      name: 'estimate',
      format: 'h:mm',
      admin: {
        description: 'Hours you expect it to take, such as 1:30.',
        descriptionAppearance: 'tooltip',
        placeholder: 'No estimate',
      },
    }),
    {
      name: 'description',
      type: 'textarea',
      admin: { placeholder: 'What is this task about?' },
    },
    {
      name: 'subtasks',
      type: 'join',
      collection: 'tasks',
      on: 'parent',
      defaultSort: 'createdAt',
    },
    {
      name: 'attachments',
      type: 'upload',
      relationTo: 'files',
      hasMany: true,
    },
    {
      name: 'startDate',
      type: 'date',
      admin: { ...dayOnly, placeholder: 'No start date' },
    },
    {
      name: 'parent',
      type: 'relationship',
      relationTo: 'tasks',
      admin: { hidden: true },
      filterOptions: parentOptions,
      validate: async (
        value,
        { data, event, id, overrideAccess, previousValue, req },
      ) => {
        const parent = relationId(value);

        if (parent === undefined || parent === relationId(previousValue)) {
          return true;
        }

        // Like the built-in relationship check, look the parent up on save, not on every change.
        if (event === 'onChange') return true;

        const options = parentOptions({ data, id });
        const { totalDocs } = await req.frogbot.count({
          collection: 'tasks',
          overrideAccess: overrideAccess ?? false,
          req,
          where: {
            and: [
              { id: { equals: parent } },
              ...(options === true ? [] : [options]),
            ],
          },
        });

        return (
          totalDocs > 0 || 'Pick another task in this project as the parent.'
        );
      },
    },
    autonumberField({
      name: 'number',
      scope: 'project',
      admin: { hidden: true },
    }),
    autonumberKeyField({
      name: 'key',
      number: 'number',
      prefix: 'key',
      admin: { condition: () => false },
    }),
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

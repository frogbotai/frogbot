import type { WidgetInstance } from 'frogbot';

import { isManager } from '../../roles';

const DAY = 86_400_000;

/**
 * Home until a person arranges their own: the greeting, the numbers, My tasks beside Projects,
 * then today's meetings and, for admins and managers, the invoices to chase. "Today" is the
 * server's day.
 */
export const homeSections = (
  user: { id: number | string } | null,
): WidgetInstance[] => {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(start.getTime() + DAY);
  const money = isManager(user);

  const sections: WidgetInstance[] = [
    { widgetSlug: 'welcome', width: 'full' },
    { widgetSlug: 'numbers', width: 'full' },
    {
      widgetSlug: 'collection-query',
      width: 'large',
      data: {
        title: 'My tasks',
        relatedCollection: 'tasks',
        where: {
          and: [
            { completed: { not_equals: true } },
            ...(user ? [{ assignee: { equals: user.id } }] : []),
          ],
        },
        sortField: 'dueDate',
        sortDirection: 'asc',
        limit: 8,
        fields: ['project', 'status', 'dueDate'],
      },
    },
    { widgetSlug: 'projects', width: 'small' },
    {
      widgetSlug: 'collection-query',
      width: money ? 'medium' : 'full',
      data: {
        title: 'Meetings today',
        relatedCollection: 'meetings',
        where: {
          and: [
            { start: { greater_than_equal: start.toISOString() } },
            { start: { less_than: end.toISOString() } },
          ],
        },
        sortField: 'start',
        sortDirection: 'asc',
        limit: 6,
        fields: ['client', 'type'],
      },
    },
  ];

  if (money) {
    sections.push({
      widgetSlug: 'collection-query',
      width: 'medium',
      data: {
        title: 'Invoices to chase',
        relatedCollection: 'invoices',
        where: { status: { in: ['sent', 'overdue'] } },
        sortField: 'dueDate',
        sortDirection: 'asc',
        limit: 6,
        fields: ['client', 'status', 'total'],
      },
    });
  }

  return sections;
};

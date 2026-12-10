import type { DashboardConfig } from 'frogbot';

const DAY = 86_400_000;

type Layout = Extract<
  NonNullable<DashboardConfig['defaultLayout']>,
  (...args: never[]) => unknown
>;

const seesMoney = (user: unknown) => {
  const roles =
    typeof user === 'object' && user !== null && 'roles' in user
      ? user.roles
      : undefined;

  return (
    Array.isArray(roles) &&
    roles.some((role) => role === 'admin' || role === 'manager')
  );
};

/** The widgets this template adds to the built-in ones. */
export const homeWidgets: DashboardConfig['widgets'] = [
  {
    slug: 'numbers',
    Component: '/components/home/StatsWidget#StatsWidget',
    label: 'Numbers',
    minWidth: 'medium',
  },
  {
    slug: 'projects',
    Component: '/components/home/ProjectsWidget#ProjectsWidget',
    label: 'Projects',
    minWidth: 'small',
  },
];

/**
 * Home until a person arranges their own: the greeting, the numbers, My tasks beside Projects,
 * then today's meetings and, for admins and managers, the invoices to chase. "Today" is the
 * server's day.
 */
export const homeLayout: Layout = ({ req }) => {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(start.getTime() + DAY);
  const money = seesMoney(req.user);

  return [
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
            ...(req.user ? [{ assignee: { equals: req.user.id } }] : []),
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
    ...(money
      ? [
          {
            widgetSlug: 'collection-query' as const,
            width: 'medium' as const,
            data: {
              title: 'Invoices to chase',
              relatedCollection: 'invoices' as const,
              where: { status: { in: ['sent', 'overdue'] } },
              sortField: 'dueDate',
              sortDirection: 'asc' as const,
              limit: 6,
              fields: ['client', 'status', 'total'],
            },
          },
        ]
      : []),
  ];
};

const DAY = 86_400_000;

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

/**
 * Home until a person arranges their own: the greeting, the numbers, My tasks beside Projects,
 * then today's meetings and, for admins and managers, the invoices to chase. "Today" is the
 * server's day.
 */
export const homeSections = (user: { id: number | string } | null) => {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(start.getTime() + DAY);
  const money = seesMoney(user);

  return [
    { widgetSlug: 'welcome' as const, width: 'full' as const },
    { widgetSlug: 'numbers' as const, width: 'full' as const },
    {
      widgetSlug: 'collection-query' as const,
      width: 'large' as const,
      data: {
        title: 'My tasks',
        relatedCollection: 'tasks' as const,
        where: {
          and: [
            { completed: { not_equals: true } },
            ...(user ? [{ assignee: { equals: user.id } }] : []),
          ],
        },
        sortField: 'dueDate',
        sortDirection: 'asc' as const,
        limit: 8,
        fields: ['project', 'status', 'dueDate'],
      },
    },
    { widgetSlug: 'projects' as const, width: 'small' as const },
    {
      widgetSlug: 'collection-query' as const,
      width: money ? ('medium' as const) : ('full' as const),
      data: {
        title: 'Meetings today',
        relatedCollection: 'meetings' as const,
        where: {
          and: [
            { start: { greater_than_equal: start.toISOString() } },
            { start: { less_than: end.toISOString() } },
          ],
        },
        sortField: 'start',
        sortDirection: 'asc' as const,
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

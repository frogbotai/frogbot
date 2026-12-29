import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  List,
  ListItem,
  Meter,
  OptionPill,
} from '@frogbotai/ui';
import { PlusSignIcon } from '@frogbotai/ui/icons';
import type { Where, WidgetServerProps } from 'frogbot';

const colors = ['blue', 'green', 'purple', 'pink', 'yellow', 'red'] as const;

const SHOWN = 6;

function startOfToday(): Date {
  const now = new Date();

  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

/**
 * Asana Home's projects: the projects with the most open work first, each with its open and
 * overdue counts and a bar of how much is done. The database counts the tasks, one number per
 * project, so the widget never loads them.
 */
export async function ProjectsWidget({ permissions, req }: WidgetServerProps) {
  const countTasks = async (where: Where) => {
    const { groups } = await req.frogbot.aggregate({
      collection: 'tasks',
      groupBy: 'project',
      overrideAccess: false,
      req,
      values: { tasks: { count: true } },
      where: { and: [{ project: { exists: true } }, where] },
    });

    return new Map(
      groups.map(({ group, values }) => [
        group.project as number | string,
        values.tasks,
      ]),
    );
  };

  const [open, overdue, done] = await Promise.all([
    countTasks({ completed: { not_equals: true } }),
    countTasks({
      completed: { not_equals: true },
      dueDate: { less_than: startOfToday().toISOString() },
    }),
    countTasks({ completed: { equals: true } }),
  ]);

  const busiest = [...open.keys()];
  const { docs: busy } = busiest.length
    ? await req.frogbot.find({
        collection: 'projects',
        depth: 0,
        overrideAccess: false,
        pagination: false,
        req,
        select: { key: true, name: true },
        where: { id: { in: busiest } },
      })
    : { docs: [] };

  const openOf = (id: number | string) => open.get(id) ?? 0;
  const top = busy
    .sort((a, b) => openOf(b.id) - openOf(a.id) || a.name.localeCompare(b.name))
    .slice(0, SHOWN);

  const { docs: idle } =
    top.length < SHOWN
      ? await req.frogbot.find({
          collection: 'projects',
          depth: 0,
          limit: SHOWN - top.length,
          overrideAccess: false,
          req,
          select: { key: true, name: true },
          sort: 'name',
          ...(top.length
            ? { where: { id: { not_in: top.map(({ id }) => id) } } }
            : {}),
        })
      : { docs: [] };

  const shown = [...top, ...idle].map((project, index) => {
    const count = {
      done: done.get(project.id) ?? 0,
      open: open.get(project.id) ?? 0,
      overdue: overdue.get(project.id) ?? 0,
    };

    return {
      color: colors[index % colors.length],
      count: { ...count, total: count.open + count.done },
      project,
    };
  });

  const canCreate = Boolean(permissions?.collections?.projects?.create);

  return (
    <Card className="asana-projects">
      <CardHeader className="asana-projects__header">
        <CardTitle>Projects</CardTitle>
        <div className="asana-projects__actions">
          {shown.length ? (
            <a className="asana-projects__all" href="/collections/projects">
              Show all projects
            </a>
          ) : null}
          {canCreate ? (
            <Button asChild size="icon" variant="ghost">
              <a
                aria-label="New project"
                href="/collections/projects/create"
                title="New project"
              >
                <PlusSignIcon aria-hidden size={16} />
              </a>
            </Button>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="asana-projects__content">
        {shown.length ? (
          <List>
            {shown.map(({ color, count, project }) => (
              <ListItem
                className="asana-projects__row"
                href={`/collections/tasks?where[project][equals]=${project.id}`}
                key={project.id}
                leading={
                  <OptionPill
                    aria-hidden
                    className="asana-projects__icon"
                    color={color}
                  >
                    {project.key.slice(0, 3)}
                  </OptionPill>
                }
                meta={
                  <>
                    <span>{count.open} open</span>
                    {count.overdue ? (
                      <span className="asana-projects__overdue">
                        {count.overdue} overdue
                      </span>
                    ) : null}
                  </>
                }
                subtitle={
                  <Meter
                    aria-label={`${count.done} of ${count.total} tasks done`}
                    className="asana-projects__meter"
                    max={count.total || 1}
                    showValue={false}
                    tone="success"
                    value={count.done}
                  />
                }
                title={project.name}
              />
            ))}
          </List>
        ) : (
          <EmptyState
            action={
              canCreate ? (
                <Button asChild size="sm" variant="outline">
                  <a href="/collections/projects/create">New project</a>
                </Button>
              ) : undefined
            }
            size="compact"
            title="No projects yet"
          />
        )}
      </CardContent>
    </Card>
  );
}

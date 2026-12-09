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
import type { WidgetServerProps } from 'frogbot';

const colors = ['blue', 'green', 'purple', 'pink', 'yellow', 'red'] as const;

const SHOWN = 6;

type Counts = { done: number; open: number; overdue: number; total: number };

function startOfToday(): number {
  const now = new Date();

  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
}

/**
 * Asana Home's projects: the projects with the most open work first, each with its open and
 * overdue counts and a bar of how much is done. The counts come from one tasks query.
 */
export async function ProjectsWidget({ permissions, req }: WidgetServerProps) {
  const [{ docs: projects }, { docs: tasks }] = await Promise.all([
    req.frogbot.find({
      collection: 'projects',
      depth: 0,
      limit: 100,
      overrideAccess: false,
      req,
      select: { key: true, name: true },
      sort: 'name',
    }),
    req.frogbot.find({
      collection: 'tasks',
      depth: 0,
      limit: 1000,
      overrideAccess: false,
      req,
      select: { completed: true, dueDate: true, project: true },
      where: { project: { exists: true } },
    }),
  ]);

  const today = startOfToday();
  const counts = new Map<number | string, Counts>();

  for (const task of tasks) {
    const project =
      typeof task.project === 'object' ? task.project?.id : task.project;

    if (project === null || project === undefined) continue;

    const count = counts.get(project) ?? {
      done: 0,
      open: 0,
      overdue: 0,
      total: 0,
    };

    count.total += 1;

    if (task.completed) count.done += 1;
    else {
      count.open += 1;
      if (task.dueDate && new Date(task.dueDate).getTime() < today) {
        count.overdue += 1;
      }
    }

    counts.set(project, count);
  }

  const empty: Counts = { done: 0, open: 0, overdue: 0, total: 0 };
  const shown = projects
    .map((project, index) => ({
      color: colors[index % colors.length],
      count: counts.get(project.id) ?? empty,
      project,
    }))
    .sort((a, b) => b.count.open - a.count.open)
    .slice(0, SHOWN);

  const canCreate = Boolean(permissions?.collections?.projects?.create);

  return (
    <Card className="asana-projects">
      <CardHeader className="asana-projects__header">
        <CardTitle>Projects</CardTitle>
        <div className="asana-projects__actions">
          {projects.length ? (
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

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

const healthColor = {
  'on-track': 'green',
  'at-risk': 'yellow',
  'off-track': 'red',
} as const;

const healthLabel = {
  'on-track': 'On track',
  'at-risk': 'At risk',
  'off-track': 'Off track',
} as const;

type Health = keyof typeof healthColor;

const SHOWN = 6;

type Counts = { open: number; overdue: number };

function startOfToday(): number {
  const now = new Date();

  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
}

type Project = {
  id: number | string;
  key: string;
  name: string;
  health?: Health;
};

type Row = {
  id: number | string;
  key?: unknown;
  name?: unknown;
  health?: unknown;
};

const idOf = (value: unknown): number | string | undefined =>
  typeof value === 'object' && value !== null && 'id' in value
    ? idOf(value.id)
    : typeof value === 'number' || typeof value === 'string'
      ? value
      : undefined;

const toProject = ({ health, id, key, name }: Row): Project => ({
  health:
    typeof health === 'string' && health in healthColor
      ? (health as Health)
      : undefined,
  id,
  key: String(key ?? ''),
  name: String(name ?? ''),
});

const isOpen = {
  or: [{ completed: { equals: false } }, { completed: { exists: false } }],
};

/**
 * Home's projects: the ones with the most open work first, each with its key colored by health,
 * its open and overdue counts and a bar of how many tasks are done. Open and overdue come from
 * one query of open tasks; done comes from a count per shown project.
 */
export async function ProjectsWidget({ permissions, req }: WidgetServerProps) {
  const { docs: tasks } = await req.frogbot.find({
    collection: 'tasks',
    depth: 0,
    overrideAccess: false,
    pagination: false,
    req,
    select: { dueDate: true, project: true },
    where: { and: [{ project: { exists: true } }, isOpen] },
  });

  const today = startOfToday();
  const counts = new Map<number | string, Counts>();

  for (const task of tasks) {
    const project = idOf(task.project);

    if (project === undefined) continue;

    const count = counts.get(project) ?? { open: 0, overdue: 0 };

    count.open += 1;
    if (task.dueDate && new Date(String(task.dueDate)).getTime() < today) {
      count.overdue += 1;
    }

    counts.set(project, count);
  }

  const busiest = [...counts.keys()];
  const { docs: busy } = busiest.length
    ? await req.frogbot.find({
        collection: 'projects',
        depth: 0,
        overrideAccess: false,
        pagination: false,
        req,
        select: { health: true, key: true, name: true },
        where: { id: { in: busiest } },
      })
    : { docs: [] };

  const openOf = (project: Project) => counts.get(project.id)?.open ?? 0;
  const top = busy
    .map(toProject)
    .sort((a, b) => openOf(b) - openOf(a) || a.name.localeCompare(b.name))
    .slice(0, SHOWN);

  const { docs: idle } =
    top.length < SHOWN
      ? await req.frogbot.find({
          collection: 'projects',
          depth: 0,
          limit: SHOWN - top.length,
          overrideAccess: false,
          req,
          select: { health: true, key: true, name: true },
          sort: 'name',
          ...(top.length
            ? { where: { id: { not_in: top.map(({ id }) => id) } } }
            : {}),
        })
      : { docs: [] };

  const projects = [...top, ...idle.map(toProject)];
  const done = await Promise.all(
    projects.map(
      async ({ id }) =>
        (
          await req.frogbot.count({
            collection: 'tasks',
            overrideAccess: false,
            req,
            where: {
              and: [
                { project: { equals: id } },
                { completed: { equals: true } },
              ],
            },
          })
        ).totalDocs,
    ),
  );

  const shown = projects.map((project, index) => {
    const { open, overdue } = counts.get(project.id) ?? { open: 0, overdue: 0 };
    const finished = done[index] ?? 0;

    return {
      color: project.health ? healthColor[project.health] : ('gray' as const),
      count: { done: finished, open, overdue, total: open + finished },
      project,
    };
  });

  const canCreate = Boolean(permissions?.collections?.projects?.create);

  return (
    <Card className="agency-projects">
      <CardHeader className="agency-projects__header">
        <CardTitle>Projects</CardTitle>
        <div className="agency-projects__actions">
          {shown.length ? (
            <a className="agency-projects__all" href="/collections/projects">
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
      <CardContent className="agency-projects__content">
        {shown.length ? (
          <List>
            {shown.map(({ color, count, project }) => (
              <ListItem
                className="agency-projects__row"
                href={`/collections/tasks?where[project][equals]=${project.id}`}
                key={project.id}
                leading={
                  <OptionPill
                    aria-hidden
                    className="agency-projects__icon"
                    color={color}
                    title={
                      project.health ? healthLabel[project.health] : undefined
                    }
                  >
                    {project.key.slice(0, 3)}
                  </OptionPill>
                }
                meta={
                  <>
                    <span>{count.open} open</span>
                    {count.overdue ? (
                      <span className="agency-projects__overdue">
                        {count.overdue} overdue
                      </span>
                    ) : null}
                  </>
                }
                subtitle={
                  <Meter
                    aria-label={`${count.done} of ${count.total} tasks done`}
                    className="agency-projects__meter"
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

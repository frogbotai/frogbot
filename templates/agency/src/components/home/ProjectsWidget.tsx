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

import { isPastDue } from '../../days';
import { relationId } from '../../hooks/tasks';
import { healthOptions } from '../../options';

const SHOWN = 6;

type Counts = { open: number; overdue: number };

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
    where: {
      and: [{ project: { exists: true } }, { completed: { not_equals: true } }],
    },
  });

  const today = new Date();
  const counts = new Map<number | string, Counts>();

  for (const task of tasks) {
    const project = relationId(task.project);

    if (project === undefined) continue;

    const count = counts.get(project) ?? { open: 0, overdue: 0 };

    count.open += 1;
    if (isPastDue(task.dueDate, today)) {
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

  const openOf = (id: number | string) => counts.get(id)?.open ?? 0;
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
          select: { health: true, key: true, name: true },
          sort: 'name',
          ...(top.length
            ? { where: { id: { not_in: top.map(({ id }) => id) } } }
            : {}),
        })
      : { docs: [] };

  const projects = [...top, ...idle];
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
    const health = healthOptions.find(({ value }) => value === project.health);

    return {
      count: { done: finished, open, overdue, total: open + finished },
      health,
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
            {shown.map(({ count, health, project }) => (
              <ListItem
                className="agency-projects__row"
                href={`/collections/tasks?where[project][equals]=${project.id}`}
                key={project.id}
                leading={
                  <OptionPill
                    aria-hidden
                    className="agency-projects__icon"
                    color={health?.color ?? 'gray'}
                    title={health?.label}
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

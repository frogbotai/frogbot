import { Card, CardContent, Stat, StatGrid } from '@frogbotai/ui';
import type { WidgetServerProps } from 'frogbot';
import type { ReactNode } from 'react';

import { dollars, homeNumbers, hoursLabel } from './numbers';

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

function NumberCard({
  children,
  href,
  note,
}: {
  children: ReactNode;
  href: string;
  note: string;
}) {
  return (
    <a className="agency-numbers__link fb-slide-up-1" href={href}>
      <Card>
        <CardContent>
          {children}
          <p className="agency-numbers__note">{note}</p>
        </CardContent>
      </Card>
    </a>
  );
}

/**
 * Home's headline numbers, one card each: my open tasks, my hours this week with a two-week
 * trend, unpaid invoices and the open pipeline. The two money cards show only to people who can
 * read invoices and deals, whatever layout they saved.
 */
export async function StatsWidget({ permissions, req }: WidgetServerProps) {
  const money = {
    deals: Boolean(permissions?.collections?.deals?.read),
    invoices: Boolean(permissions?.collections?.invoices?.read),
  };

  const n = await homeNumbers({ money, req });
  const cards = 2 + Number(Boolean(n.unpaid)) + Number(Boolean(n.pipeline));

  return (
    <StatGrid
      className="agency-numbers"
      columns={cards === 4 ? 4 : cards === 3 ? 3 : 2}
    >
      <NumberCard
        href="/collections/tasks"
        note={n.overdueTasks ? `${n.overdueTasks} overdue` : 'None overdue'}
      >
        <Stat label="My open tasks" value={n.openTasks} />
      </NumberCard>
      <NumberCard
        href="/collections/time-entries"
        note={
          n.lastWeekToDateSeconds
            ? `${hoursLabel(n.lastWeekToDateSeconds)} by this day last week`
            : 'Nothing logged by this day last week'
        }
      >
        <Stat
          change={
            n.lastWeekToDateSeconds
              ? (n.weekSeconds - n.lastWeekToDateSeconds) /
                n.lastWeekToDateSeconds
              : undefined
          }
          changeLabel="vs last week"
          label="Hours this week"
          trend={n.dailyHours}
          value={hoursLabel(n.weekSeconds)}
        />
      </NumberCard>
      {n.unpaid ? (
        <NumberCard
          href="/collections/invoices"
          note={`${plural(n.unpaid.count, 'invoice')} · ${n.unpaid.overdue} overdue`}
        >
          <Stat label="Unpaid invoices" value={dollars(n.unpaid.total)} />
        </NumberCard>
      ) : null}
      {n.pipeline ? (
        <NumberCard
          href="/collections/deals"
          note={`${plural(n.pipeline.count, 'deal')} · ${dollars(n.pipeline.weighted)} weighted`}
        >
          <Stat label="Open pipeline" value={dollars(n.pipeline.total)} />
        </NumberCard>
      ) : null}
    </StatGrid>
  );
}

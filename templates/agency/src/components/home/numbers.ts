import type { FrogBotRequest, Where } from 'frogbot';

const DAY = 86_400_000;

/** How many days of hours the trend line on Home covers. */
export const TREND_DAYS = 14;

export const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate());

/** Monday 00:00 of the week `date` falls in. */
export const startOfWeek = (date: Date) => {
  const day = startOfDay(date);

  return new Date(day.getTime() - ((day.getDay() + 6) % 7) * DAY);
};

/** Seconds as `6h 30m`, or `6h` on the hour. */
export const hoursLabel = (seconds: number) => {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  return rest ? `${hours}h ${rest}m` : `${hours}h`;
};

/** Whole dollars, for headline numbers: `$48,000`. */
export const dollars = (value: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value);

const numberOr0 = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

export type HomeNumbers = {
  openTasks: number;
  overdueTasks: number;
  /** Seconds logged since Monday. */
  weekSeconds: number;
  /** Seconds logged last week through the same weekday, so the two compare fairly. */
  lastWeekToDateSeconds: number;
  /** Hours per day for the last `TREND_DAYS` days, oldest first. */
  dailyHours: number[];
  /** Left out when the person can't read invoices. */
  unpaid?: { count: number; overdue: number; total: number };
  /** Left out when the person can't read deals. */
  pipeline?: { count: number; total: number; weighted: number };
};

/**
 * The four numbers on Home, each read with the person's own access. The money numbers are left
 * out for anyone who can't read invoices or deals.
 */
export async function homeNumbers({
  money,
  req,
  today = new Date(),
}: {
  money: { deals: boolean; invoices: boolean };
  req: FrogBotRequest;
  today?: Date;
}): Promise<HomeNumbers> {
  const user = req.user?.id;
  const midnight = startOfDay(today);
  const week = startOfWeek(today);
  const lastWeek = new Date(week.getTime() - 7 * DAY);
  const trendFrom = new Date(midnight.getTime() - (TREND_DAYS - 1) * DAY);
  const mine: Where[] = [
    { assignee: { equals: user } },
    { completed: { not_equals: true } },
  ];

  const [open, overdue, time] = await Promise.all([
    req.frogbot.count({
      collection: 'tasks',
      overrideAccess: false,
      req,
      where: { and: mine },
    }),
    req.frogbot.count({
      collection: 'tasks',
      overrideAccess: false,
      req,
      where: {
        and: [...mine, { dueDate: { less_than: midnight.toISOString() } }],
      },
    }),
    req.frogbot.find({
      collection: 'time-entries',
      depth: 0,
      overrideAccess: false,
      pagination: false,
      req,
      select: { date: true, duration: true },
      where: {
        and: [
          { person: { equals: user } },
          { date: { greater_than_equal: trendFrom.toISOString() } },
        ],
      },
    }),
  ]);

  const dailyHours = Array.from({ length: TREND_DAYS }, () => 0);
  const sameDayLastWeek = midnight.getTime() - 7 * DAY;
  let weekSeconds = 0;
  let lastWeekToDateSeconds = 0;

  for (const entry of time.docs) {
    const at = startOfDay(new Date(String(entry.date))).getTime();
    const seconds = numberOr0(entry.duration);
    const index = Math.round((at - trendFrom.getTime()) / DAY);

    if (index >= 0 && index < TREND_DAYS) dailyHours[index] += seconds / 3600;
    if (at >= week.getTime()) weekSeconds += seconds;
    else if (at >= lastWeek.getTime() && at <= sameDayLastWeek) {
      lastWeekToDateSeconds += seconds;
    }
  }

  const numbers: HomeNumbers = {
    openTasks: open.totalDocs,
    overdueTasks: overdue.totalDocs,
    weekSeconds,
    lastWeekToDateSeconds,
    dailyHours,
  };

  if (money.invoices) {
    const { docs } = await req.frogbot.find({
      collection: 'invoices',
      depth: 0,
      overrideAccess: false,
      pagination: false,
      req,
      select: { status: true, total: true },
      where: { status: { in: ['sent', 'overdue'] } },
    });

    numbers.unpaid = {
      count: docs.length,
      overdue: docs.filter(({ status }) => status === 'overdue').length,
      total: docs.reduce((sum, { total }) => sum + numberOr0(total), 0),
    };
  }

  if (money.deals) {
    const { docs } = await req.frogbot.find({
      collection: 'deals',
      depth: 0,
      overrideAccess: false,
      pagination: false,
      req,
      select: { amount: true, probability: true },
      where: { stage: { not_in: ['won', 'lost'] } },
    });

    numbers.pipeline = {
      count: docs.length,
      total: docs.reduce((sum, { amount }) => sum + numberOr0(amount), 0),
      weighted: docs.reduce(
        (sum, { amount, probability }) =>
          sum + numberOr0(amount) * numberOr0(probability),
        0,
      ),
    };
  }

  return numbers;
}

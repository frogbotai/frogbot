import type { FrogBotRequest } from 'frogbot';

import { calendarDay } from '../../days';

const DAY = 86_400_000;

/** Days in one period of the chart and of the headline numbers. */
export const PERIOD_DAYS = 30;

/** Periods the chart shows, oldest first; the last one ends today. */
export const PERIODS = 4;

/** The statuses of an invoice that went out, so not a draft or void. */
const BILLED = ['sent', 'paid', 'overdue'];

type Client = { id: number | string; name: string };

export type ClientRevenue = Client & {
  billed: number;
  paid: number;
  outstanding: number;
};

export type Revenue = {
  /** Each period's last day, such as `Nov 10`. */
  labels: string[];
  /** Invoiced per period, by issue date. Drafts and void invoices never count. */
  billed: number[];
  /** Paid per period, by the day it was paid. */
  paid: number[];
  /** Sent and overdue invoices, not paid yet. */
  outstanding: number;
  overdue: number;
  overdueCount: number;
  /** Clients with the most billed first, without the ones in the trash. */
  clients: ClientRevenue[];
  invoices: number;
};

/**
 * What the studio billed and was paid, read with the person's own access, in 30-day periods that
 * end today, so the newest period is never a half-finished month.
 */
export async function revenue({
  req,
  today = new Date(),
}: {
  req: FrogBotRequest;
  today?: Date;
}): Promise<Revenue> {
  const end = calendarDay(today).getTime() + DAY;

  const span = PERIOD_DAYS * DAY;
  const first = end - PERIODS * span;

  const perPeriod = async (field: 'issueDate' | 'paidAt', status: string[]) => {
    const { groups } = await req.frogbot.aggregate({
      collection: 'invoices',
      groupBy: { field, by: 'day' },
      overrideAccess: false,
      req,
      values: { total: { sum: 'total' } },
      where: {
        [field]: {
          greater_than_equal: new Date(first).toISOString(),
          less_than: new Date(end).toISOString(),
        },
        status: { in: status },
      },
    });

    const totals = Array.from({ length: PERIODS }, () => 0);

    for (const { group, values } of groups) {
      const day = new Date(String(group[field])).getTime();

      totals[Math.floor((day - first) / span)] += values.total;
    }

    return totals;
  };

  const [billed, paid, byClient] = await Promise.all([
    perPeriod('issueDate', BILLED),
    perPeriod('paidAt', ['paid']),
    req.frogbot.aggregate({
      collection: 'invoices',
      depth: 1,
      groupBy: ['client', 'status'],
      overrideAccess: false,
      populate: { clients: { name: true } },
      req,
      values: { invoices: { count: true }, total: { sum: 'total' } },
      where: { status: { in: BILLED } },
    }),
  ]);

  const clients = new Map<number | string, ClientRevenue>();
  let outstanding = 0;
  let overdue = 0;
  let overdueCount = 0;
  let invoices = 0;

  for (const { group, values } of byClient.groups) {
    const settled = group.status === 'paid';

    invoices += values.invoices;
    if (!settled) outstanding += values.total;

    if (group.status === 'overdue') {
      overdue += values.total;
      overdueCount += values.invoices;
    }

    const client = group.client as Client | number | string | null;

    if (!client || typeof client !== 'object') continue;

    const row = clients.get(client.id) ?? {
      id: client.id,
      name: client.name,
      billed: 0,
      paid: 0,
      outstanding: 0,
    };

    row.billed += values.total;
    if (settled) row.paid += values.total;
    else row.outstanding += values.total;
    clients.set(client.id, row);
  }

  return {
    labels: Array.from({ length: PERIODS }, (_, index) =>
      new Date(first + (index + 1) * span - DAY).toLocaleDateString('en-US', {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      }),
    ),
    billed,
    paid,
    outstanding,
    overdue,
    overdueCount,
    clients: [...clients.values()].sort(
      (a, b) => b.billed - a.billed || a.name.localeCompare(b.name),
    ),
    invoices,
  };
}

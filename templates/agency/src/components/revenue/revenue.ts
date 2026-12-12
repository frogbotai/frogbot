import type { FrogBotRequest } from 'frogbot';

import { calendarDay } from '../../days';
import { relationId } from '../../hooks/tasks';

const DAY = 86_400_000;

/** Days in one period of the chart and of the headline numbers. */
export const PERIOD_DAYS = 30;

/** Periods the chart shows, oldest first; the last one ends today. */
export const PERIODS = 4;

export type ClientRevenue = {
  id: number | string;
  name: string;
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
  /** Clients with the most billed first. */
  clients: ClientRevenue[];
  invoices: number;
};

const numberOr0 = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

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
  const period = (iso: unknown) => {
    if (typeof iso !== 'string') return undefined;

    const index = Math.floor((new Date(iso).getTime() - first) / span);

    return index >= 0 && index < PERIODS ? index : undefined;
  };

  const { docs } = await req.frogbot.find({
    collection: 'invoices',
    depth: 1,
    overrideAccess: false,
    pagination: false,
    req,
    select: {
      client: true,
      issueDate: true,
      paidAt: true,
      status: true,
      total: true,
    },
    where: { status: { in: ['sent', 'paid', 'overdue'] } },
  });

  const billed = Array.from({ length: PERIODS }, () => 0);
  const paid = Array.from({ length: PERIODS }, () => 0);
  const clients = new Map<number | string, ClientRevenue>();
  let outstanding = 0;
  let overdue = 0;
  let overdueCount = 0;

  for (const invoice of docs) {
    const total = numberOr0(invoice.total);
    const settled = invoice.status === 'paid';
    const issuedIn = period(invoice.issueDate);
    const paidIn = settled ? period(invoice.paidAt) : undefined;

    if (issuedIn !== undefined) billed[issuedIn] += total;
    if (paidIn !== undefined) paid[paidIn] += total;
    if (!settled) outstanding += total;

    if (invoice.status === 'overdue') {
      overdue += total;
      overdueCount += 1;
    }

    const id = relationId(invoice.client);

    if (id === undefined) continue;

    const name =
      typeof invoice.client === 'object' && invoice.client
        ? String(invoice.client.name)
        : '';

    const row = clients.get(id) ?? {
      id,
      name,
      billed: 0,
      paid: 0,
      outstanding: 0,
    };

    row.billed += total;
    if (settled) row.paid += total;
    else row.outstanding += total;
    clients.set(id, row);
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
    invoices: docs.length,
  };
}

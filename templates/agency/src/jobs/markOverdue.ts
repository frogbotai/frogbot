import { notify } from '@frogbotai/plugin-notifications';
import type { FrogBotRequest, TaskConfig } from 'frogbot';
import { FROGBOT_QUEUE } from 'frogbot';

import { relationId } from '../hooks/tasks';

const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate());

/**
 * Marks every sent invoice whose due date has passed as overdue, and tells its client's owner.
 * Returns the ids it marked. An invoice due today is not overdue yet, and a second run finds
 * nothing new.
 */
export async function markOverdueInvoices({
  req,
  today = new Date(),
}: {
  req: FrogBotRequest;
  today?: Date;
}): Promise<(number | string)[]> {
  const { docs } = await req.frogbot.find({
    collection: 'invoices',
    depth: 1,
    overrideAccess: true,
    pagination: false,
    req,
    where: {
      and: [
        { status: { equals: 'sent' } },
        { dueDate: { less_than: startOfDay(today).toISOString() } },
      ],
    },
  });

  for (const invoice of docs) {
    await req.frogbot.update({
      collection: 'invoices',
      id: invoice.id,
      data: { status: 'overdue' },
      depth: 0,
      overrideAccess: true,
      req,
    });

    const client =
      typeof invoice.client === 'object' ? invoice.client : undefined;

    const owner = relationId(client?.owner);

    if (owner === undefined) continue;

    await notify(req, {
      user: owner,
      title: `${invoice.reference} to ${client?.name ?? 'a client'} is overdue`,
      link: `/collections/invoices/${invoice.id}`,
      kind: 'overdue',
      source: 'invoices',
    });
  }

  return docs.map(({ id }) => id);
}

/** Runs `markOverdueInvoices` every day at 6 AM server time, on FrogBot's own runner. */
export const markOverdueTask: TaskConfig = {
  slug: 'mark-overdue-invoices',
  label: 'Mark overdue invoices',
  schedule: [{ cron: '0 6 * * *', queue: FROGBOT_QUEUE }],
  outputSchema: [{ name: 'marked', type: 'number', required: true }],
  handler: async ({ req }) => ({
    output: { marked: (await markOverdueInvoices({ req })).length },
  }),
};

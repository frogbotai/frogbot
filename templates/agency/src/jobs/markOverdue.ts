import { notify } from '@frogbotai/plugin-notifications';
import type { FrogBotRequest, TaskConfig } from 'frogbot';
import { FROGBOT_QUEUE } from 'frogbot';

import { calendarDay } from '../days';
import { relationId } from '../hooks/tasks';
import { isManager } from '../roles';

/**
 * Marks every sent invoice whose due date has passed as overdue, and tells its client's owner when
 * they are an admin or a manager, since members can't read invoices. Only the status is written,
 * so an invoice whose project is in the trash or has moved to another client is still marked.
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
        { dueDate: { less_than: calendarDay(today).toISOString() } },
      ],
    },
  });

  for (const invoice of docs) {
    await req.frogbot.db.updateOne({
      collection: 'invoices',
      id: invoice.id,
      data: { status: 'overdue', updatedAt: new Date().toISOString() },
      returning: false,
    });

    const client =
      typeof invoice.client === 'object' ? invoice.client : undefined;

    const owner = relationId(client?.owner);

    if (owner === undefined || !(await managerById(req, owner))) continue;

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

const managerById = async (req: FrogBotRequest, id: number | string) => {
  const {
    docs: [user],
  } = await req.frogbot.find({
    collection: 'users',
    depth: 0,
    limit: 1,
    overrideAccess: true,
    req,
    select: { roles: true },
    where: { id: { equals: id } },
  });

  return isManager(user);
};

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

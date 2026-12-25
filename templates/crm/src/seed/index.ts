import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { CollectionSlug, FrogBotRequest, TypedUser } from 'frogbot';

import { ACTIVITIES } from './activities';
import { COMPANIES } from './companies';
import { CONTACTS } from './contacts';
import { at } from './dates';
import { DEALS } from './deals';
import { TASKS } from './tasks';

/** The collections the sample fills. The seed only runs while all of them are empty. */
export const SAMPLE_COLLECTIONS = [
  'companies',
  'contacts',
  'deals',
  'activities',
  'tasks',
] as const;

type SeedArgs = {
  req: FrogBotRequest;
  today: Date;
};

type ID = TypedUser['id'];

type Added = { collection: CollectionSlug; id: number | string };

const LOGOS_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'logos',
);

/** Whether any collection the sample fills already has a record, counting the trash. */
export async function hasRecords({
  req,
}: {
  req: FrogBotRequest;
}): Promise<boolean> {
  const counts = await Promise.all(
    SAMPLE_COLLECTIONS.map((collection) =>
      req.frogbot.count({ collection, overrideAccess: true, req, trash: true }),
    ),
  );

  return counts.some(({ totalDocs }) => totalDocs > 0);
}

/**
 * Adds a small sales team's week: companies with logos, contacts, deals, activities
 * and tasks. Every date is an offset from `today`. It creates no login: records are
 * owned by the signed-in user. If it fails partway, it deletes the records it added,
 * so the CRM is empty again and the seed can be retried.
 */
export async function seed(args: SeedArgs): Promise<void> {
  const added: Added[] = [];

  try {
    await addSample(args, added);
  } catch (err) {
    for (const { collection, id } of added.reverse()) {
      await args.req.frogbot
        .delete({ collection, id, overrideAccess: true, req: args.req })
        .catch((cleanupErr: unknown) =>
          args.req.frogbot.logger.error(
            { err: cleanupErr, collection, id },
            'Removing a partly added sample record failed',
          ),
        );
    }

    throw err;
  }
}

async function addSample(
  { req, today }: SeedArgs,
  added: Added[],
): Promise<void> {
  const create = async <T extends CollectionSlug>(
    collection: T,
    data: Parameters<typeof req.frogbot.create<T>>[0]['data'],
    more: { filePath?: string } = {},
  ): Promise<ID> => {
    const { id } = await req.frogbot.create({
      collection,
      data,
      overrideAccess: true,
      req,
      ...more,
    });

    added.push({ collection, id });

    return id as ID;
  };

  const owner = req.user?.id;
  const companies = new Map<string, ID>();
  const contacts = new Map<string, ID>();
  const deals = new Map<string, ID>();

  for (const { logo, ...company } of COMPANIES) {
    const media = await create(
      'media',
      { alt: `${company.name} logo` },
      { filePath: path.join(LOGOS_DIR, logo) },
    );

    companies.set(
      company.name,
      await create('companies', { ...company, logo: media, owner }),
    );
  }

  for (const { company, lastContactedDaysAgo, ...contact } of CONTACTS) {
    contacts.set(
      contact.name,
      await create('contacts', {
        ...contact,
        company: companies.get(company),
        lastContacted: at(today, -lastContactedDaysAgo),
        owner,
      }),
    );
  }

  for (const { company, contact, closeInDays, ...deal } of DEALS) {
    deals.set(
      deal.name,
      await create('deals', {
        ...deal,
        company: companies.get(company),
        contact: contacts.get(contact),
        closeDate: at(today, closeInDays),
        owner,
      }),
    );
  }

  for (const {
    day,
    hour,
    minute = 0,
    minutes,
    deal,
    contacts: names,
    ...activity
  } of ACTIVITIES) {
    const start = at(today, day, hour, minute);

    await create('activities', {
      ...activity,
      start,
      end: new Date(Date.parse(start) + minutes * 60 * 1000).toISOString(),
      deal: deal ? deals.get(deal) : undefined,
      contacts: names.map((name) => contacts.get(name)!),
      owner,
    });
  }

  for (const { dueInDays, deal, contact, ...task } of TASKS) {
    await create('tasks', {
      ...task,
      completed: task.status === 'done',
      dueDate: at(today, dueInDays),
      deal: deal ? deals.get(deal) : undefined,
      contact: contact ? contacts.get(contact) : undefined,
      assignee: owner,
    });
  }
}

import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { notify } from '@frogbotai/plugin-notifications';
import type { CollectionSlug, FrogBotRequest } from 'frogbot';

import { SAMPLE_RECORDS } from '../hooks/rules';
import { isManager } from '../roles';
import {
  DEALS,
  INVOICES,
  TIME_MINUTES,
  TIME_NOTES,
  TIME_PER_PROJECT,
} from './billing';
import { CLIENTS } from './clients';
import { at, day } from './dates';
import { FOLDERS } from './drive';
import { MEETINGS } from './meetings';
import { type Person, TEAMMATES } from './people';
import { PROJECTS } from './projects';
import { richText } from './richText';
import { OVERDUE_TASK, TASKS } from './tasks';
import { MEMORIES, PLAYBOOKS, UPDATES } from './team';

/** The collections the sample records fill. Loading only runs while all of them are empty. */
export const SAMPLE_COLLECTIONS = [
  'projects',
  'tasks',
  'meetings',
  'clients',
  'contacts',
  'deals',
  'time-entries',
  'invoices',
  'updates',
  'playbooks',
] as const satisfies CollectionSlug[];

type ID = number | string;

type Added = { collection: CollectionSlug; id: ID };

const dir = path.dirname(fileURLToPath(import.meta.url));

const MINUTE = 60;

/** Whether any collection the sample fills has a record, in the trash or not. */
export async function hasSampleData({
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
 * Loads Pondside Studio's workspace: five teammates, clients with logos and contacts, projects
 * with covers, tasks, meetings, deals, invoices, time, updates, playbooks, a Drive with sample
 * files and three unread notifications for the person loading them. Every date is relative to
 * `today`. It only adds: if it fails partway, it deletes what it added, so it can run again.
 */
export async function seed({
  req,
  today = new Date(),
}: {
  req: FrogBotRequest;
  today?: Date;
}): Promise<void> {
  const added: Added[] = [];

  try {
    await addSample({ req, today, added });
  } catch (err) {
    for (const { collection, id } of added.reverse()) {
      await req.frogbot
        .delete({ collection, id, overrideAccess: true, req })
        .catch((cleanupErr: unknown) =>
          req.frogbot.logger.error(
            { err: cleanupErr, collection, id },
            'Removing a partly added sample record failed',
          ),
        );
    }

    throw err;
  }
}

async function addSample({
  added,
  req,
  today,
}: {
  added: Added[];
  req: FrogBotRequest;
  today: Date;
}) {
  const create = async <T extends CollectionSlug>(
    collection: T,
    data: Record<string, unknown>,
    more: { draft?: boolean; filePath?: string } = {},
  ): Promise<ID> => {
    const doc = await req.frogbot.create({
      collection,
      data: data as never,
      context: { [SAMPLE_RECORDS]: true },
      depth: 0,
      overrideAccess: true,
      req,
      ...more,
    });

    added.push({ collection, id: doc.id });

    return doc.id;
  };

  const people = await addPeople({ req, create });
  const person = (key: Person | null) => (key ? people.get(key) : null);

  const clients = new Map<string, ID>();
  const contacts = new Map<string, ID>();

  for (const {
    contacts: clientContacts,
    logo,
    owner,
    sinceDaysAgo,
    ...client
  } of CLIENTS) {
    const id = await create('clients', {
      ...client,
      logo: logo
        ? await create(
            'media',
            { alt: `${client.name} logo` },
            { filePath: path.join(dir, 'logos', logo) },
          )
        : undefined,
      owner: owner ? person(owner) : undefined,
      since: sinceDaysAgo === undefined ? undefined : day(today, -sinceDaysAgo),
    });

    clients.set(client.name, id);

    for (const contact of clientContacts) {
      contacts.set(
        contact.name,
        await create('contacts', {
          ...contact,
          client: id,
          phone: `+1415555${String(1000 + contacts.size * 37).slice(-4)}`,
        }),
      );
    }
  }

  const projects = new Map<string, ID>();

  for (const {
    client,
    cover,
    end,
    lead,
    members,
    start,
    ...project
  } of PROJECTS) {
    projects.set(
      project.key,
      await create('projects', {
        ...project,
        client: clients.get(client),
        cover: await create(
          'media',
          { alt: `${project.name} cover` },
          { filePath: path.join(dir, 'covers', cover) },
        ),
        lead: person(lead),
        members: members.map(person),
        startDate: start === undefined ? undefined : day(today, start),
        endDate: end === undefined ? undefined : day(today, end),
      }),
    );
  }

  const files = new Map<string, ID>();

  for (const folder of FOLDERS) {
    const folderID = await create('folders', {
      name: folder.name,
      grants: [{ to: 'everyone', level: 'view' }],
    });

    for (const name of folder.files) {
      files.set(
        name,
        await create(
          'files',
          { _h_folders: folderID },
          { filePath: path.join(dir, 'files', name) },
        ),
      );
    }
  }

  const tasksByProject = new Map<string, ID[]>();
  const tasks = new Map<string, ID>();

  for (const task of TASKS) {
    const { attachment, comments = [], subtasks = [] } = task;

    const id = await create('tasks', {
      title: task.title,
      project: projects.get(task.project),
      status: task.status,
      completed: task.status === 'done',
      priority: task.priority,
      assignee: person(task.assignee),
      startDate: task.start === null ? undefined : day(today, task.start),
      dueDate: task.due === null ? undefined : day(today, task.due),
      estimate: task.estimate === null ? undefined : task.estimate * 3600,
      attachments: attachment ? [files.get(attachment)] : [],
    });

    tasks.set(task.title, id);

    tasksByProject.set(task.project, [
      ...(tasksByProject.get(task.project) ?? []),
      id,
    ]);

    for (const subtask of subtasks) {
      await create('tasks', {
        title: subtask.title,
        parent: id,
        status: subtask.status,
        completed: subtask.status === 'done',
        assignee: person(subtask.assignee),
      });
    }

    for (const text of comments) {
      await create('comments', {
        body: richText(text),
        collection: 'tasks',
        documentId: String(id),
      });
    }
  }

  for (const {
    client,
    contacts: names = [],
    day: days,
    hour,
    minute,
    minutes,
    project,
    ...meeting
  } of MEETINGS) {
    const start = at(today, workday(today, days), hour, minute);

    await create('meetings', {
      ...meeting,
      start,
      end: new Date(Date.parse(start) + minutes * MINUTE * 1000).toISOString(),
      client: client ? clients.get(client) : undefined,
      project: project ? projects.get(project) : undefined,
      attendees: meeting.attendees.map(person),
      contacts: names.map((name) => contacts.get(name)),
    });
  }

  for (const { client, closeIn, contact, owner, ...deal } of DEALS) {
    await create('deals', {
      ...deal,
      client: clients.get(client),
      contact: contact ? contacts.get(contact) : undefined,
      closeDate: day(today, closeIn),
      owner: person(owner),
    });
  }

  const bills: Array<{ project: string; window: [number, number]; id: ID }> =
    [];

  const invoices: ID[] = [];

  for (const {
    bills: window,
    client,
    due,
    issued,
    paid,
    project,
    ...invoice
  } of INVOICES) {
    const id = await create('invoices', {
      ...invoice,
      client: clients.get(client),
      project: projects.get(project),
      issueDate: issued === undefined ? undefined : day(today, issued),
      dueDate: due === undefined ? undefined : day(today, due),
      paidAt: paid === undefined ? undefined : day(today, paid),
    });

    invoices.push(id);

    if (window) bills.push({ project, window, id });
  }

  for (const project of PROJECTS) {
    const count = TIME_PER_PROJECT[project.key] ?? 0;
    const to = Math.min(project.end ?? 0, 0);
    const from = Math.max(project.start ?? to - 30, to - 45);
    const projectTasks = tasksByProject.get(project.key) ?? [];

    for (let index = 0; index < count; index++) {
      const offset = weekday(
        today,
        to - Math.round((index * (to - from)) / Math.max(count - 1, 1)),
      );

      const billable = index % 7 !== 3;

      const invoice = billable
        ? bills.find(
            (bill) =>
              bill.project === project.key &&
              offset >= bill.window[0] &&
              offset < bill.window[1],
          )?.id
        : undefined;

      await create('time-entries', {
        description:
          TIME_NOTES[(index * 3 + project.key.length) % TIME_NOTES.length],
        date: day(today, offset),
        person: person(project.members[index % project.members.length]),
        project: projects.get(project.key),
        task:
          index % 3 === 0
            ? projectTasks[index % projectTasks.length]
            : undefined,
        duration: TIME_MINUTES[index % TIME_MINUTES.length] * MINUTE,
        billable,
        invoice,
      });
    }
  }

  const updates: ID[] = [];

  for (const { author, body, draft, project, ...update } of UPDATES) {
    updates.push(
      await create(
        'updates',
        {
          ...update,
          project: projects.get(project),
          author: person(author),
          body: richText(...body),
          _status: draft ? 'draft' : 'published',
        },
        { draft: Boolean(draft) },
      ),
    );
  }

  for (const { body, draft, ...playbook } of PLAYBOOKS) {
    await create(
      'playbooks',
      {
        ...playbook,
        body: richText(...body),
        _status: draft ? 'draft' : 'published',
      },
      { draft: Boolean(draft) },
    );
  }

  await addNotifications({
    req,
    added,
    me: people.get('me'),
    links: {
      task: tasks.get('Proofread the API reference'),
      update: updates[3],
      invoice: invoices[7],
      overdueTask: tasks.get(OVERDUE_TASK),
    },
    actors: { theo: people.get('theo'), priya: people.get('priya') },
  });

  await addMemories({ req });
}

/**
 * The studio-wide facts, when the app keeps memories (`--ai none` turns memory off). Saving the
 * same text twice updates the memory, so a retry after a failed load adds no duplicates.
 */
async function addMemories({ req }: { req: FrogBotRequest }) {
  if (!req.frogbot.config.memory) return;

  for (const text of MEMORIES) {
    await req.frogbot.memory.save({ scope: 'team', req, text, pinned: true });
  }
}

/**
 * The calendar offset of the `count`th working day after `today`, or before it when negative, so
 * tomorrow's meetings land on the next working day whatever day `today` is. 0 stays today.
 */
function workday(today: Date, count: number): number {
  let offset = 0;

  for (let left = Math.abs(count); left > 0;) {
    offset += Math.sign(count);

    const weekdayOf = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() + offset,
    ).getDay();

    if (weekdayOf !== 0 && weekdayOf !== 6) left -= 1;
  }

  return offset;
}

/** A day offset moved back off a weekend, so time is logged Monday to Friday. */
function weekday(today: Date, offset: number): number {
  const date = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() + offset,
  );

  const shift = date.getDay() === 0 ? 2 : date.getDay() === 6 ? 1 : 0;

  return offset - shift;
}

type Create = <T extends CollectionSlug>(
  collection: T,
  data: Record<string, unknown>,
  more?: { draft?: boolean; filePath?: string },
) => Promise<ID>;

/**
 * The person loading the records (`me`) and Pondside's five teammates. A teammate whose email
 * already exists is reused, so loading again after a reset adds nobody twice. Each new one gets a
 * random password nobody is told, so they can't sign in until an admin resets it.
 */
async function addPeople({
  create,
  req,
}: {
  create: Create;
  req: FrogBotRequest;
}): Promise<Map<Person, ID>> {
  const people = new Map<Person, ID>();
  const me = req.user?.id ?? (await firstUser(req));

  if (me !== undefined) people.set('me', me);

  for (const { key, role, ...teammate } of TEAMMATES) {
    const { docs } = await req.frogbot.find({
      collection: 'users',
      where: { email: { equals: teammate.email } },
      depth: 0,
      limit: 1,
      overrideAccess: true,
      req,
    });

    people.set(
      key,
      docs[0]?.id ??
        (await create('users', {
          ...teammate,
          roles: [role],
          password: randomBytes(32).toString('base64url'),
        })),
    );
  }

  return people;
}

async function firstUser(req: FrogBotRequest): Promise<ID | undefined> {
  const { docs } = await req.frogbot.find({
    collection: 'users',
    depth: 0,
    limit: 1,
    sort: 'createdAt',
    overrideAccess: true,
    req,
  });

  return docs[0]?.id;
}

/**
 * Three unread notifications for the person loading the records, each opening a record they can
 * read: a member, who can't open invoices, hears about an overdue task instead.
 */
async function addNotifications({
  actors,
  added,
  links,
  me,
  req,
}: {
  actors: { priya?: ID; theo?: ID };
  added: Added[];
  links: { invoice?: ID; overdueTask?: ID; task?: ID; update?: ID };
  me?: ID;
  req: FrogBotRequest;
}) {
  if (me === undefined) return;

  const notes = [
    {
      title: 'Theo assigned you “Proofread the API reference”',
      link: `/collections/tasks/${links.task}`,
      actor: actors.theo,
      kind: 'assigned',
      source: 'tasks',
    },
    {
      title: 'Priya posted an update: Patient portal is off track',
      link: `/collections/updates/${links.update}`,
      actor: actors.priya,
      kind: 'update',
      source: 'updates',
    },
    !req.user || isManager(req.user)
      ? {
          title: 'An invoice to Lumen Labs is 10 days overdue',
          link: `/collections/invoices/${links.invoice}`,
          kind: 'overdue',
          source: 'invoices',
        }
      : {
          title: `“${OVERDUE_TASK}” is 2 days overdue`,
          link: `/collections/tasks/${links.overdueTask}`,
          kind: 'overdue',
          source: 'tasks',
        },
  ];

  for (const note of notes) {
    const doc = await notify(req, { user: me, ...note });

    added.push({ collection: 'notifications', id: doc.id });
  }
}

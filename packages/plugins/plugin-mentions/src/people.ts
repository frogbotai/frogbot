import { formatAdminURL, type FrogBotRequest } from 'frogbot';

import type { FreshMention, Origin } from './indexing/sync.js';

type Id = number | string;

type Doc = Record<string, unknown> & { id: Id };

type Notifications = {
  notify: (
    req: FrogBotRequest,
    input: {
      actor?: Id;
      excerpt?: string;
      kind?: string;
      link?: string;
      source?: string;
      title: string;
      user: Id;
    },
  ) => Promise<unknown>;
  userSlug: string;
};

const NOTIFICATIONS_KEY = 'plugin-notifications';

function asUser(req: FrogBotRequest, user: unknown): FrogBotRequest {
  const own = { user };
  const pick = (key: PropertyKey) => (key === 'user' ? own : req);

  return new Proxy(req, {
    get: (_target, key) => Reflect.get(pick(key), key, pick(key)),
    has: (_target, key) => Reflect.has(pick(key), key),
    set: (_target, key, value) => Reflect.set(pick(key), key, value, pick(key)),
  });
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

/** A person's title field, or the part of their email before the @. Never a whole email address. */
export function personName(person: Doc, titleField: string | undefined): string {
  const name = text(titleField && person[titleField]) ?? text(person.email);

  if (!name) return 'Someone';

  return /^\S+@\S+$/.test(name.trim()) ? name.trim().split('@')[0] : name;
}

function labelOf(labels: unknown, fallback: string): string {
  if (typeof labels === 'string') return labels;

  if (labels && typeof labels === 'object') {
    const first = (labels as Record<string, unknown>).en ?? Object.values(labels)[0];

    if (typeof first === 'string') return first;
  }

  return fallback;
}

/**
 * With plugin-notifications installed, tells each person a save newly mentioned that they were
 * mentioned, unless they saved it or can't read the record. A person skipped for access is named
 * to the saver instead: "Sam wasn't notified: no access to this deal", or "Someone you mentioned"
 * when the saver can't read that person. A person mentioned in a
 * comment is left to plugin-comments, which notifies them itself. Runs in the save's transaction.
 */
export async function notifyPeople(args: {
  fresh: FreshMention[];
  origin: Origin;
  req: FrogBotRequest;
  sourceDoc: Doc;
}): Promise<void> {
  const { fresh, origin, req, sourceDoc } = args;
  const { collections, config } = req.frogbot;
  const notifications = config.custom[NOTIFICATIONS_KEY] as Notifications | undefined;

  if (!notifications?.notify) return;

  const { userSlug } = notifications;
  const saver = req.user && req.user.collection === userSlug ? req.user : undefined;
  const people = [
    ...new Set(
      fresh
        .filter((mention) => mention.target?.relationTo === userSlug)
        .map((mention) => String(mention.target?.value))
        .filter((id) => id !== String(saver?.id)),
    ),
  ];

  if (!people.length) return;

  const { docs } = await req.frogbot.find({
    collection: userSlug,
    depth: 0,
    overrideAccess: true,
    pagination: false,
    req,
    where: { id: { in: people } },
  });

  const users = collections[userSlug]?.config;
  const source = collections[origin.source.relationTo]?.config;
  const userTitle = users?.admin?.useAsTitle;
  const nameOf = (person: Doc) => personName(person, userTitle);

  const sourceTitle = text(source?.admin?.useAsTitle && sourceDoc[source.admin.useAsTitle]);
  const singular = labelOf(source?.labels?.singular, origin.source.relationTo).toLowerCase();
  const link = formatAdminURL({
    adminRoute: config.routes.admin,
    path: `/collections/${origin.source.relationTo}/${origin.source.value}`,
  });

  const byId = new Map((docs as Doc[]).map((person) => [String(person.id), person]));
  const unreached: string[] = [];

  for (const id of people) {
    const person = byId.get(id);

    if (!person) continue;

    const mention = fresh.find((item) => String(item.target?.value) === id);
    const canRead = await req.frogbot
      .findByID({
        collection: origin.source.relationTo,
        depth: 0,
        disableErrors: true,
        id: origin.source.value,
        overrideAccess: false,
        req: asUser(req, { ...person, collection: userSlug }),
        select: {},
      })
      .catch(() => null);

    if (canRead && origin.comment !== undefined) continue;

    if (canRead) {
      await notifications.notify(req, {
        ...(saver ? { actor: saver.id } : {}),
        excerpt: mention?.excerpt || undefined,
        kind: 'mention',
        link,
        source: 'plugin-mentions',
        title: `${saver ? nameOf(saver) : 'Someone'} mentioned you in ${sourceTitle ?? `a ${singular}`}`,
        user: person.id,
      });

      continue;
    }

    if (saver) unreached.push(id);
  }

  if (!saver || !unreached.length) return;

  const { docs: visible } = await req.frogbot.find({
    collection: userSlug,
    depth: 0,
    overrideAccess: false,
    pagination: false,
    req,
    where: { id: { in: unreached } },
  });

  const named = new Map((visible as Doc[]).map((person) => [String(person.id), person]));

  for (const id of unreached) {
    const person = named.get(id);

    await notifications.notify(req, {
      kind: 'mention-not-sent',
      link,
      source: 'plugin-mentions',
      title: `${person ? nameOf(person) : 'Someone you mentioned'} wasn't notified: no access to this ${singular}`,
      user: saver.id,
    });
  }
}

import { notify } from '@frogbotai/plugin-notifications';
import type { CollectionAfterChangeHook, FrogBotRequest } from 'frogbot';

import { relationId } from './tasks';

/** Set on `req.context` while sample records load, so the rules below don't fire for them. */
export const SAMPLE_RECORDS = 'sampleRecords';

const loadingSamples = (req: FrogBotRequest) =>
  Boolean(req.context?.[SAMPLE_RECORDS]);

const nameOf = (req: FrogBotRequest) => {
  const name = req.user && 'name' in req.user ? req.user.name : undefined;

  return typeof name === 'string' && name ? name : 'Someone';
};

const nameById = async (req: FrogBotRequest, id: number | string) => {
  const {
    docs: [user],
  } = await req.frogbot.find({
    collection: 'users',
    depth: 0,
    limit: 1,
    overrideAccess: true,
    req,
    select: { name: true },
    where: { id: { equals: id } },
  });

  return user?.name || 'Someone';
};

/**
 * Tells the new assignee when a task is handed to them, on create or on a change of assignee.
 * Nobody hears about a task they assigned to themselves.
 */
export const notifyAssignee: CollectionAfterChangeHook = async ({
  doc,
  previousDoc,
  req,
}) => {
  const assignee = relationId(doc.assignee);

  if (
    loadingSamples(req) ||
    assignee === undefined ||
    assignee === relationId(previousDoc?.assignee) ||
    assignee === req.user?.id
  ) {
    return doc;
  }

  await notify(req, {
    user: assignee,
    actor: req.user?.id,
    title: `${nameOf(req)} assigned you “${doc.title}”`,
    link: `/collections/tasks/${doc.id}`,
    kind: 'assigned',
    source: 'tasks',
  });

  return doc;
};

/**
 * When an update is published, its health becomes the project's health, and the project's lead
 * and members hear about it, except its author and whoever published it. Saving a draft, or
 * saving a published update again, does neither. An update with no health leaves the project's
 * health alone, and an update on a project in the trash tells nobody.
 */
export const publishUpdate: CollectionAfterChangeHook = async ({
  doc,
  previousDoc,
  req,
}) => {
  const published =
    doc._status === 'published' && previousDoc?._status !== 'published';

  const projectId = relationId(doc.project);

  if (loadingSamples(req) || !published || projectId === undefined) return doc;

  const {
    docs: [project],
  } = await req.frogbot.find({
    collection: 'projects',
    depth: 0,
    limit: 1,
    overrideAccess: true,
    req,
    where: { id: { equals: projectId } },
  });

  if (!project) return doc;

  if (doc.health) {
    await req.frogbot.update({
      collection: 'projects',
      id: projectId,
      data: { health: doc.health },
      depth: 0,
      overrideAccess: true,
      req,
    });
  }

  const author = relationId(doc.author);
  const people = new Set(
    [project.lead, ...(Array.isArray(project.members) ? project.members : [])]
      .map(relationId)
      .filter((id): id is number | string => id !== undefined)
      .filter((id) => id !== author && id !== req.user?.id),
  );

  const writer =
    author === undefined || author === req.user?.id
      ? nameOf(req)
      : await nameById(req, author);

  for (const user of people) {
    await notify(req, {
      user,
      actor: author ?? req.user?.id,
      title: `${writer} posted an update on ${project.name}: ${doc.title}`,
      link: `/collections/updates/${doc.id}`,
      kind: 'update',
      source: 'updates',
    });
  }

  return doc;
};

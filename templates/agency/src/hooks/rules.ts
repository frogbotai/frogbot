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
 * and members hear about it, except whoever published it. Saving a draft, or saving a published
 * update again, does neither.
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

  const project = await req.frogbot.update({
    collection: 'projects',
    id: projectId,
    data: { health: doc.health },
    depth: 0,
    overrideAccess: true,
    req,
  });

  const people = new Set(
    [project.lead, ...(Array.isArray(project.members) ? project.members : [])]
      .map(relationId)
      .filter((id) => id !== undefined && id !== req.user?.id),
  );

  for (const user of people) {
    await notify(req, {
      user: user as number | string,
      actor: req.user?.id,
      title: `${nameOf(req)} posted an update on ${project.name}: ${doc.title}`,
      link: `/collections/updates/${doc.id}`,
      kind: 'update',
      source: 'updates',
    });
  }

  return doc;
};

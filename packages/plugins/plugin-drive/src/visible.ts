import { AsyncLocalStorage } from 'node:async_hooks';

import type { DocID, FrogBotRequest } from 'frogbot';
import type { Where } from 'payload';

import { relationId } from './entry.js';
import { chunks, type DriveRuntime, driveUser } from './runtime.js';

const VISIBLE_CONTEXT_KEY = 'driveVisibleFolders';

const ALL_CONTEXT_KEY = 'driveAccessToAll';

/** The folders a person can see, and those of them they can edit, trash included. */
export type DriveVisible = { read: DocID[]; edit: DocID[] };

type Remembered = { who: string; value: Promise<DriveVisible>; settled?: true; stale?: true };

const insideWalk = new AsyncLocalStorage<true>();

function who(req: FrogBotRequest): string | undefined {
  const user = req.user as { id?: DocID; collection?: string } | null | undefined;

  return user && user.id !== undefined ? `${user.collection ?? ''}:${String(user.id)}` : undefined;
}

/** Whether the request's user skips Drive's rule, asked once per request. */
export async function hasAccessToAll(runtime: DriveRuntime, req: FrogBotRequest): Promise<boolean> {
  const person = who(req);

  if (!runtime.userHasAccessToAll || person === undefined) return false;

  const known = req.context[ALL_CONTEXT_KEY] as { who: string; value: boolean } | undefined;

  if (known?.who === person) return known.value;

  const value = (await runtime.userHasAccessToAll({ req })) === true;

  req.context[ALL_CONTEXT_KEY] = { who: person, value };

  return value;
}

/** Forget the folders worked out for this request, after it created a folder or changed one's sharing. */
export function forgetVisible(req: FrogBotRequest): void {
  const known = req.context[VISIBLE_CONTEXT_KEY] as Remembered | undefined;

  if (known) known.stale = true;
}

function sharedDirectly(runtime: DriveRuntime, me: DocID | undefined): Where {
  return {
    or: [
      { everyone: { in: ['view', 'edit'] } },
      ...(me === undefined
        ? []
        : [{ owner: { equals: me } }, { viewers: { in: [me] } }, { editors: { in: [me] } }]),
    ],
  };
}

function editsDirectly(doc: Record<string, unknown>, me: DocID | undefined): boolean {
  if (doc.everyone === 'edit') return true;

  if (me === undefined) return false;

  const editors = Array.isArray(doc.editors) ? doc.editors.map(relationId) : [];

  return (
    String(relationId(doc.owner)) === String(me) || editors.some((id) => String(id) === String(me))
  );
}

async function walk(runtime: DriveRuntime, req: FrogBotRequest): Promise<DriveVisible> {
  const me = driveUser(runtime, req);
  const level = new Map<string, { id: DocID; edit: boolean }>();
  const { docs: roots } = await req.frogbot.find({
    collection: runtime.foldersSlug,
    where: sharedDirectly(runtime, me),
    select: { owner: true, editors: true, everyone: true },
    depth: 0,
    trash: true,
    pagination: false,
    overrideAccess: true,
    req,
  });

  for (const doc of roots) {
    level.set(String(doc.id), { id: doc.id, edit: editsDirectly(doc, me) });
  }

  let frontier = [...level.values()];

  while (frontier.length > 0) {
    const next: { id: DocID; edit: boolean }[] = [];

    for (const edit of [true, false]) {
      const parents = frontier.filter((entry) => entry.edit === edit).map(({ id }) => id);

      for (const part of chunks(parents)) {
        const { docs } = await req.frogbot.find({
          collection: runtime.foldersSlug,
          where: { [runtime.folderField]: { in: part } },
          select: { [runtime.folderField]: true },
          depth: 0,
          trash: true,
          pagination: false,
          overrideAccess: true,
          req,
        });

        for (const doc of docs) {
          const known = level.get(String(doc.id));

          if (known && (known.edit || !edit)) continue;

          const entry = { id: doc.id, edit };

          level.set(String(doc.id), entry);
          next.push(entry);
        }
      }
    }

    frontier = next;
  }

  const all = [...level.values()];

  return { read: all.map(({ id }) => id), edit: all.filter((e) => e.edit).map(({ id }) => id) };
}

/**
 * The folders the request's user can see: those they own, are a viewer or editor of, or whose
 * general access is set, and every folder inside them, however deep. Each is editable when the
 * nearest such folder above it, or itself, lets them edit. Worked out once per request.
 */
export async function visibleFolders(
  runtime: DriveRuntime,
  req: FrogBotRequest,
): Promise<DriveVisible> {
  const person = who(req);

  if (person === undefined) return { read: [], edit: [] };

  const known = req.context[VISIBLE_CONTEXT_KEY] as Remembered | undefined;

  if (known?.who === person && !known.stale) {
    return known.settled || !insideWalk.getStore() ? known.value : walk(runtime, req);
  }

  const entry: Remembered = {
    who: person,
    value: insideWalk.run(true, () => walk(runtime, req)),
  };

  entry.value.then(
    () => {
      entry.settled = true;
    },
    () => {
      entry.stale = true;
    },
  );

  req.context[VISIBLE_CONTEXT_KEY] = entry;

  return entry.value;
}

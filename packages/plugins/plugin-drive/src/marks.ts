import type { CollectionConfig, DocID, Endpoint, FrogBotRequest } from 'frogbot';

import { asItem, failure, readBody, requireUser } from './endpoints/shared.js';
import { driveError } from './errors.js';
import { collectionOf, type DriveRuntime, MARKS_SLUG } from './runtime.js';
import type { DriveItem, DriveItemKind } from './types.js';

/** One person's mark on a file or folder: starred, and when they last opened it. */
export type DriveMark = {
  id: DocID;
  kind: DriveItemKind;
  item: string;
  starred?: boolean | null;
  openedAt?: string | null;
  updatedAt?: string;
};

const MARK_LIMIT = 50;

function toMark(doc: Record<string, unknown>): DriveMark {
  return {
    id: doc.id as DocID,
    kind: doc.kind === 'folder' ? 'folder' : 'file',
    item: String(doc.item),
    starred: doc.starred === true,
    openedAt: typeof doc.openedAt === 'string' ? doc.openedAt : null,
    ...(typeof doc.updatedAt === 'string' ? { updatedAt: doc.updatedAt } : {}),
  };
}

function userId(req: FrogBotRequest): DocID {
  const id = (req.user as { id?: DocID } | null | undefined)?.id;

  if (id === undefined) throw driveError('drive.signed-out');

  return id;
}

/** The hidden per-person collection behind Starred and Recent. Only Drive's endpoints write it. */
export function marksCollection(runtime: DriveRuntime): CollectionConfig {
  const own = ({ req }: { req: FrogBotRequest }) =>
    req.user ? { user: { equals: (req.user as { id: DocID }).id } } : false;

  return {
    slug: MARKS_SLUG,
    admin: { hidden: true },
    access: { create: () => false, read: own, update: () => false, delete: own },
    custom: { frogbot: { internal: true } },
    graphQL: false,
    fields: [
      {
        name: 'user',
        type: 'relationship',
        relationTo: runtime.usersSlug,
        required: true,
        index: true,
      },
      { name: 'kind', type: 'select', options: ['file', 'folder'], required: true },
      { name: 'item', type: 'text', required: true, index: true },
      { name: 'starred', type: 'checkbox', defaultValue: false, index: true },
      { name: 'openedAt', type: 'date', index: true },
    ],
  };
}

/** The person's marks on these items, keyed `kind:id`. */
export async function marksFor(
  req: FrogBotRequest,
  items: readonly DriveItem[],
): Promise<Map<string, DriveMark>> {
  if (items.length === 0 || !req.user) return new Map();

  const { docs } = await req.frogbot.find({
    collection: MARKS_SLUG,
    where: {
      and: [
        { user: { equals: userId(req) } },
        { item: { in: [...new Set(items.map(({ id }) => String(id)))] } },
      ],
    },
    depth: 0,
    pagination: false,
    overrideAccess: true,
    req,
  });

  return new Map(docs.map(toMark).map((mark) => [`${mark.kind}:${mark.item}`, mark]));
}

/** The person's most recently opened, or starred, items, newest first, up to 50. */
export async function markedItems(
  req: FrogBotRequest,
  view: 'recent' | 'starred',
): Promise<DriveMark[]> {
  const { docs } = await req.frogbot.find({
    collection: MARKS_SLUG,
    where: {
      and: [
        { user: { equals: userId(req) } },
        view === 'recent' ? { openedAt: { exists: true } } : { starred: { equals: true } },
      ],
    },
    sort: view === 'recent' ? ['-openedAt', '-id'] : ['-updatedAt', '-id'],
    limit: MARK_LIMIT,
    depth: 0,
    overrideAccess: true,
    req,
  });

  return docs.map(toMark);
}

/** Removes every person's marks on items deleted for good. */
export async function forgetMarks(req: FrogBotRequest, items: readonly DriveItem[]): Promise<void> {
  for (const kind of ['file', 'folder'] as const) {
    const ids = items.filter((item) => item.kind === kind).map(({ id }) => String(id));

    if (ids.length === 0) continue;

    await req.frogbot.delete({
      collection: MARKS_SLUG,
      where: { and: [{ kind: { equals: kind } }, { item: { in: ids } }] },
      depth: 0,
      overrideAccess: true,
      req,
    });
  }
}

/**
 * `POST /api/drive/mark`: stars or unstars an item for the person (`starred`), or records that
 * they opened it (`opened: true`), which puts it at the top of Recent. Needs read access.
 */
export function markEndpoint(runtime: DriveRuntime): Endpoint {
  return {
    path: '/drive/mark',
    method: 'post',
    handler: async (req) => {
      try {
        requireUser(req);

        const body = await readBody(req);
        const item = asItem(body.item);
        const starred = body.starred;
        const opened = body.opened === true;

        if (
          !item ||
          (typeof starred !== 'boolean' && starred !== undefined) ||
          (!opened && starred === undefined)
        ) {
          throw driveError(
            'drive.invalid',
            '`item` is `{ kind, id }`, with `starred` (true or false) or `opened: true`.',
          );
        }

        await req.frogbot.findByID({
          collection: collectionOf(runtime, item.kind),
          id: item.id,
          depth: 0,
          overrideAccess: false,
          req,
        });

        const user = userId(req);
        const data = {
          ...(starred === undefined ? {} : { starred }),
          ...(opened ? { openedAt: new Date().toISOString() } : {}),
        };

        const existing = (await marksFor(req, [item])).get(`${item.kind}:${item.id}`);
        const mark = toMark(
          existing
            ? await req.frogbot.update({
                collection: MARKS_SLUG,
                id: existing.id,
                data,
                depth: 0,
                overrideAccess: true,
                req,
              })
            : await req.frogbot.create({
                collection: MARKS_SLUG,
                data: { user, kind: item.kind, item: String(item.id), ...data },
                depth: 0,
                overrideAccess: true,
                req,
              }),
        );

        return Response.json({
          item,
          starred: mark.starred === true,
          openedAt: mark.openedAt ?? null,
        });
      } catch (error) {
        return failure(req, error);
      }
    },
  };
}

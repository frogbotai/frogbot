import type {
  CollectionConfig,
  CollectionOverrides,
  DocID,
  Endpoint,
  Field,
  FrogBotRequest,
} from 'frogbot';
import { overrideFields } from 'frogbot/internal';

import { DRIVE_KINDS, isDriveKind } from './constants.js';
import { asItem, driveEndpoint } from './endpoints/shared.js';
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

/** How many marks Recent and Starred read, before dropping items the person can't open. */
export const MARK_SCAN = 200;

function toMark(doc: Record<string, unknown>): DriveMark {
  return {
    id: doc.id as DocID,
    kind: isDriveKind(doc.kind) ? doc.kind : 'file',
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

function defaultFields({ usersSlug }: DriveRuntime): Field[] {
  return [
    { name: 'user', type: 'relationship', relationTo: usersSlug, required: true, index: true },
    { name: 'kind', type: 'select', options: ['file', 'folder', 'artifact'], required: true },
    { name: 'item', type: 'text', required: true, index: true },
    { name: 'starred', type: 'checkbox', defaultValue: false, index: true },
    { name: 'openedAt', type: 'date', index: true },
  ];
}

/** The hidden per-person collection behind Starred and Recent. Only Drive's endpoints write it. */
export function marksCollection(
  runtime: DriveRuntime,
  { fields, ...overrides }: Omit<CollectionOverrides, 'slug'>,
): CollectionConfig {
  const own = ({ req }: { req: FrogBotRequest }) =>
    req.user ? { user: { equals: (req.user as { id: DocID }).id } } : false;

  return {
    graphQL: false,
    ...overrides,
    slug: MARKS_SLUG,
    custom: { frogbot: { internal: true }, ...overrides.custom },
    admin: { hidden: true, ...overrides.admin },
    access: {
      create: () => false,
      read: own,
      update: () => false,
      delete: own,
      ...overrides.access,
    },
    indexes: [{ fields: ['user', 'kind', 'item'], unique: true }, ...(overrides.indexes ?? [])],
    fields: overrideFields({
      option: '[plugin-drive] markOverrides',
      defaultFields: defaultFields(runtime),
      fields,
    }),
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

/** The person's most recently opened, or starred, items, newest first, up to `MARK_SCAN`. */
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
    limit: MARK_SCAN,
    depth: 0,
    overrideAccess: true,
    req,
  });

  return docs.map(toMark);
}

/** Removes every person's marks on items deleted for good. */
export async function forgetMarks(req: FrogBotRequest, items: readonly DriveItem[]): Promise<void> {
  for (const kind of DRIVE_KINDS) {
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

async function saveMark(
  req: FrogBotRequest,
  item: DriveItem,
  key: Record<string, unknown>,
  data: Record<string, unknown>,
): Promise<DriveMark> {
  const update = (id: DocID) =>
    req.frogbot.update({ collection: MARKS_SLUG, id, data, depth: 0, overrideAccess: true, req });

  const existing = (await marksFor(req, [item])).get(`${item.kind}:${item.id}`);

  if (existing) return toMark(await update(existing.id));

  try {
    return toMark(
      await req.frogbot.create({
        collection: MARKS_SLUG,
        data: { ...key, ...data },
        depth: 0,
        overrideAccess: true,
        req,
      }),
    );
  } catch (error) {
    const raced = (await marksFor(req, [item])).get(`${item.kind}:${item.id}`);

    if (!raced) throw error;

    return toMark(await update(raced.id));
  }
}

/**
 * `POST /api/drive/mark`: stars or unstars an item for the person (`starred`), or records that
 * they opened it (`opened: true`), which puts it at the top of Recent. Needs read access.
 */
export function markEndpoint(runtime: DriveRuntime): Endpoint {
  return driveEndpoint({
    path: '/drive/mark',
    run: async (req, body) => {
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

      const mark = await saveMark(
        req,
        item,
        { user, kind: item.kind, item: String(item.id) },
        data,
      );

      return Response.json({
        item,
        starred: mark.starred === true,
        openedAt: mark.openedAt ?? null,
      });
    },
  });
}

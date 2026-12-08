import { getRoles } from '@frogbotai/plugin-roles';
import type { DocID, Endpoint, FrogBotRequest } from 'frogbot';
import type { Where } from 'payload';

import { driveError } from '../errors.js';
import { markedItems, marksFor } from '../marks.js';
import { collectionOf, type DriveRuntime, parentOf, relationId } from '../runtime.js';
import type { DriveBrowseResult, DriveEntry, DriveItemKind, DriveView } from '../types.js';
import { failure, isDocID, isRecord, requireUser } from './shared.js';

export const BROWSE_PAGE = 50;

const TRASH_BATCH = 200;

type SortKey = 'name' | 'updatedAt';

type Cursor = { kind: DriveItemKind; value: string; id: DocID };

type Order = { key: SortKey; descending: boolean };

const SORTS = new Set(['name', '-name', 'updatedAt', '-updatedAt']);

const VIEWS = new Set<string>(['shared', 'recent', 'starred', 'trash']);

type Row = { kind: DriveItemKind; doc: Record<string, unknown> };

function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

function decodeCursor(value: string | null): Cursor | undefined {
  if (!value) return undefined;

  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));

    if (
      isRecord(parsed) &&
      (parsed.kind === 'file' || parsed.kind === 'folder') &&
      typeof parsed.value === 'string' &&
      isDocID(parsed.id)
    ) {
      return { kind: parsed.kind, value: parsed.value, id: parsed.id };
    }
  } catch {}

  throw driveError('drive.invalid', 'The cursor is not one this endpoint gave.');
}

function after(field: string, { descending }: Order, cursor: Cursor): Where {
  const past = descending ? 'less_than' : 'greater_than';

  return {
    or: [
      { [field]: { [past]: cursor.value } },
      { and: [{ [field]: { equals: cursor.value } }, { id: { [past]: cursor.id } }] },
    ],
  };
}

function toEntry(
  runtime: DriveRuntime,
  kind: DriveItemKind,
  doc: Record<string, unknown>,
): DriveEntry {
  return {
    kind,
    id: doc.id as DocID,
    name: String(doc['name'] ?? ''),
    ...(kind === 'file'
      ? {
          mimeType: (doc.mimeType as string | null | undefined) ?? null,
          filesize: (doc.filesize as number | null | undefined) ?? null,
        }
      : {}),
    owner: relationId(doc.owner) ?? null,
    parent: parentOf(runtime, doc) ?? null,
    updatedAt: String(doc.updatedAt ?? ''),
    deletedAt: (doc.deletedAt as string | null | undefined) ?? null,
  };
}

async function page({
  runtime,
  req,
  kind,
  base,
  order,
  cursor,
  limit,
  trash,
}: {
  runtime: DriveRuntime;
  req: FrogBotRequest;
  kind: DriveItemKind;
  base: Where[];
  order: Order;
  cursor: Cursor | undefined;
  limit: number;
  trash: boolean;
}): Promise<Record<string, unknown>[]> {
  const field = order.key === 'name' ? 'name' : 'updatedAt';
  const sign = order.descending ? '-' : '';
  const { docs } = await req.frogbot.find({
    collection: kind === 'folder' ? runtime.foldersSlug : runtime.filesSlug,
    where: { and: cursor ? [...base, after(field, order, cursor)] : base },
    sort: [`${sign}${field}`, `${sign}id`],
    limit,
    depth: 0,
    trash,
    overrideAccess: false,
    req,
  });

  return docs;
}

async function entries(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  rows: readonly Row[],
): Promise<DriveEntry[]> {
  const marks = await marksFor(
    req,
    rows.map(({ kind, doc }) => ({ kind, id: doc.id as DocID })),
  );

  return rows.map(({ kind, doc }) => {
    const mark = marks.get(`${kind}:${String(doc.id)}`);

    return {
      ...toEntry(runtime, kind, doc),
      starred: mark?.starred === true,
      openedAt: mark?.openedAt ?? null,
    };
  });
}

async function markedRows(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  view: 'recent' | 'starred',
  q: string,
): Promise<Row[]> {
  const marks = await markedItems(req, view);
  const found = new Map<string, Record<string, unknown>>();

  for (const kind of ['folder', 'file'] as const) {
    const ids = marks.filter((mark) => mark.kind === kind).map(({ item }) => item);

    if (ids.length === 0) continue;

    const { docs } = await req.frogbot.find({
      collection: collectionOf(runtime, kind),
      where: q ? { and: [{ id: { in: ids } }, { name: { like: q } }] } : { id: { in: ids } },
      depth: 0,
      pagination: false,
      overrideAccess: false,
      req,
    });

    for (const doc of docs) found.set(`${kind}:${String(doc.id)}`, doc);
  }

  return marks
    .flatMap(({ kind, item }) => {
      const doc = found.get(`${kind}:${item}`);

      return doc ? [{ kind, doc }] : [];
    })
    .slice(0, BROWSE_PAGE);
}

async function trashTops(runtime: DriveRuntime, req: FrogBotRequest, rows: Row[]): Promise<Row[]> {
  const parents = [
    ...new Set(rows.map(({ doc }) => parentOf(runtime, doc)).filter((id) => id !== undefined)),
  ];

  if (parents.length === 0) return rows;

  const { docs } = await req.frogbot.find({
    collection: runtime.foldersSlug,
    where: { id: { in: parents } },
    select: { deletedAt: true },
    depth: 0,
    trash: true,
    pagination: false,
    overrideAccess: true,
    req,
  });

  const trashedAt = new Map(docs.map((doc) => [String(doc.id), doc.deletedAt]));

  return rows.filter(({ doc }) => {
    const parent = parentOf(runtime, doc);

    return (
      parent === undefined || !doc.deletedAt || trashedAt.get(String(parent)) !== doc.deletedAt
    );
  });
}

async function breadcrumb(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  folder: DocID,
): Promise<DriveBrowseResult['breadcrumb']> {
  const trail: DriveBrowseResult['breadcrumb'] = [];
  const seen = new Set<string>();
  let current: DocID | undefined = folder;

  while (current !== undefined && !seen.has(String(current))) {
    seen.add(String(current));

    const doc = (await req.frogbot
      .findByID({
        collection: runtime.foldersSlug,
        id: current,
        depth: 0,
        trash: true,
        overrideAccess: false,
        req,
      })
      .catch(() => undefined)) as Record<string, unknown> | undefined;

    if (!doc) break;

    trail.unshift({ id: doc.id as DocID, name: String(doc.name ?? '') });
    current = parentOf(runtime, doc);
  }

  return trail;
}

/**
 * `GET /api/drive/browse`: a folder's child folders, then its files, as one sorted page of up to
 * 50, with the breadcrumb of the folders above it the person can open. At the root it lists what
 * the person owns. `q` matches names across Drive, and `cursor` continues from the last page.
 * `view` lists `shared` (shared with the person directly), `recent` (opened, newest first, up to
 * 50), `starred`, or `trash` (what the person owns in the trash, each trashed folder standing for
 * what went with it).
 */
export function browseEndpoint(runtime: DriveRuntime): Endpoint {
  return {
    path: '/drive/browse',
    method: 'get',
    handler: async (req) => {
      try {
        requireUser(req);

        const params = req.searchParams;
        const folderParam = params.get('folder');
        const folder = folderParam ? folderParam : undefined;
        const sort = params.get('sort') ?? 'name';
        const q = params.get('q')?.trim().slice(0, 200) ?? '';
        const viewParam = params.get('view');
        const only = params.get('kind');

        if (only !== null && only !== 'file' && only !== 'folder') {
          throw driveError('drive.invalid', 'Kind file or folder.');
        }

        if (viewParam !== null && !VIEWS.has(viewParam)) {
          throw driveError('drive.invalid', 'View shared, recent, starred or trash.');
        }

        const view = (viewParam ?? undefined) as DriveView | undefined;
        const trash = view === 'trash';
        const me = (req.user as { id: DocID }).id;

        if (view === 'recent' || view === 'starred') {
          const result: DriveBrowseResult = {
            breadcrumb: [],
            items: await entries(runtime, req, await markedRows(runtime, req, view, q)),
            nextCursor: null,
          };

          return Response.json(result);
        }

        const requested = Number(params.get('limit') ?? BROWSE_PAGE);
        const limit = Number.isInteger(requested)
          ? Math.min(Math.max(requested, 1), BROWSE_PAGE)
          : BROWSE_PAGE;

        if (!SORTS.has(sort)) {
          throw driveError('drive.invalid', 'Sort by name, -name, updatedAt or -updatedAt.');
        }

        const order: Order = {
          key: sort.replace('-', '') as SortKey,
          descending: sort.startsWith('-'),
        };

        const cursor = decodeCursor(params.get('cursor'));

        if (folder !== undefined) {
          await req.frogbot.findByID({
            collection: runtime.foldersSlug,
            id: folder,
            depth: 0,
            trash,
            overrideAccess: false,
            req,
          });
        }

        const roles = await getRoles(req);
        const sharedWithMe: Where[] = [
          { owner: { not_equals: me } },
          {
            or: [
              { 'grants.user': { equals: me } },
              { 'grants.to': { equals: 'everyone' } },
              ...(roles.length > 0 ? [{ 'grants.role': { in: roles } }] : []),
            ],
          },
        ];

        const scope = (): Where[] => {
          const named: Where[] = q ? [{ name: { like: q } }] : [];

          if (trash) return [...named, { deletedAt: { exists: true } }, { owner: { equals: me } }];

          if (view === 'shared') return [...named, ...sharedWithMe];

          if (q && folder === undefined) return named;

          return [
            ...named,
            folder === undefined
              ? { and: [{ [runtime.folderField]: { exists: false } }, { owner: { equals: me } }] }
              : { [runtime.folderField]: { equals: folder } },
          ];
        };

        const fetchRows = async (from: Cursor | undefined, count: number): Promise<Row[]> => {
          const rows: Row[] = [];

          if (only !== 'file' && (!from || from.kind === 'folder')) {
            const folders = await page({
              runtime,
              req,
              kind: 'folder',
              base: scope(),
              order,
              cursor: from,
              limit: count,
              trash,
            });

            rows.push(...folders.map((doc) => ({ kind: 'folder' as const, doc })));
          }

          if (only !== 'folder' && rows.length < count) {
            const files = await page({
              runtime,
              req,
              kind: 'file',
              base: scope(),
              order,
              cursor: from?.kind === 'file' ? from : undefined,
              limit: count - rows.length,
              trash,
            });

            rows.push(...files.map((doc) => ({ kind: 'file' as const, doc })));
          }

          return rows;
        };

        const cursorOf = ({ kind, doc }: Row): Cursor => ({
          kind,
          value: String(doc[order.key === 'name' ? 'name' : 'updatedAt'] ?? ''),
          id: doc.id as DocID,
        });

        let shown: Row[] = [];
        let next: Cursor | undefined;

        if (trash) {
          let from = cursor;
          let consumed: Row | undefined;

          scan: for (;;) {
            const batch = await fetchRows(from, TRASH_BATCH);
            const tops = new Set((await trashTops(runtime, req, batch)).map(({ doc }) => doc));

            for (const row of batch) {
              if (tops.has(row.doc)) {
                if (shown.length === limit) {
                  next = consumed && cursorOf(consumed);
                  break scan;
                }

                shown.push(row);
              }

              consumed = row;
            }

            const last = batch.at(-1);

            if (batch.length < TRASH_BATCH || !last) break;

            from = cursorOf(last);
          }
        } else {
          const rows = await fetchRows(cursor, limit + 1);
          const last = rows.length > limit ? rows[limit - 1] : undefined;

          shown = rows.slice(0, limit);
          next = last && cursorOf(last);
        }

        const nextCursor = next ? encodeCursor(next) : null;

        const result: DriveBrowseResult = {
          breadcrumb: folder === undefined ? [] : await breadcrumb(runtime, req, folder),
          items: await entries(runtime, req, shown),
          nextCursor,
        };

        return Response.json(result);
      } catch (error) {
        return failure(req, error);
      }
    },
  };
}

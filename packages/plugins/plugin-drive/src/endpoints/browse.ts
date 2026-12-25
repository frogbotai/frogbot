import type { DocID, Endpoint, FrogBotRequest } from 'frogbot';
import type { Where } from 'payload';

import { ownerFilter } from '../access.js';
import { extractArtifactPreview } from '../artifacts.js';
import { DRIVE_KINDS, DRIVE_SORTS, DRIVE_VIEWS, isDriveKind, isDriveType } from '../constants.js';
import { driveError } from '../errors.js';
import { markedItems, marksFor } from '../marks.js';
import {
  activeKinds,
  collectionOf,
  type DriveRuntime,
  editableItems,
  parentOf,
  relationId,
} from '../runtime.js';
import type {
  DriveBrowseResult,
  DriveEntry,
  DriveItemKind,
  DriveTypeFilter,
  DriveView,
} from '../types.js';
import { failure, isDocID, isRecord, requireUser } from './shared.js';

export const BROWSE_PAGE = 50;

const TRASH_BATCH = 200;

type SortKey = 'name' | 'updatedAt';

type Cursor = { kind: DriveItemKind; value: string; id: DocID };

type Order = { key: SortKey; descending: boolean };

type BrowseQuery = {
  cursor?: Cursor;
  folder?: string;
  kind?: DriveItemKind;
  limit: number;
  order: Order;
  q: string;
  type: DriveTypeFilter;
  view?: DriveView;
};

type Browse = { runtime: DriveRuntime; req: FrogBotRequest; me: DocID; query: BrowseQuery };

type Row = { kind: DriveItemKind; doc: Record<string, unknown> };

type Page = { rows: Row[]; next?: Row };

function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

function decodeCursor(value: string | null): Cursor | undefined {
  if (!value) return undefined;

  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));

    if (
      isRecord(parsed) &&
      isDriveKind(parsed.kind) &&
      typeof parsed.value === 'string' &&
      isDocID(parsed.id)
    ) {
      return { kind: parsed.kind, value: parsed.value, id: parsed.id };
    }
  } catch {}

  throw driveError('drive.invalid', 'The cursor is not one this endpoint gave.');
}

function readQuery(params: URLSearchParams): BrowseQuery {
  const kind = params.get('kind');

  if (kind !== null && !isDriveKind(kind)) {
    throw driveError('drive.invalid', 'Kind file, folder or artifact.');
  }

  const view = DRIVE_VIEWS.find((name) => name === params.get('view'));

  if (params.has('view') && !view) {
    throw driveError('drive.invalid', 'View all, yours, shared, recent, starred or trash.');
  }

  const type = params.get('type') || 'all';

  if (!isDriveType(type)) {
    throw driveError('drive.invalid', 'Type all, file, image, pdf, artifact or artifact:<slug>.');
  }

  const sort = DRIVE_SORTS.find((name) => name === (params.get('sort') ?? 'name'));

  if (!sort) {
    throw driveError('drive.invalid', 'Sort by name, -name, updatedAt or -updatedAt.');
  }

  const limit = Number(params.get('limit') ?? BROWSE_PAGE);

  return {
    cursor: decodeCursor(params.get('cursor')),
    folder: params.get('folder') || undefined,
    kind: kind ?? undefined,
    limit: Number.isInteger(limit) ? Math.min(Math.max(limit, 1), BROWSE_PAGE) : BROWSE_PAGE,
    order: { key: sort.replace('-', '') as SortKey, descending: sort.startsWith('-') },
    q: params.get('q')?.trim().slice(0, 200) ?? '',
    type,
    view,
  };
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

function nameField(kind: DriveItemKind): string {
  return kind === 'artifact' ? 'title' : 'name';
}

function sortField({ key }: Order, kind: DriveItemKind): string {
  return key === 'name' ? nameField(kind) : 'updatedAt';
}

function cursorOf(order: Order, { kind, doc }: Row): Cursor {
  return { kind, value: String(doc[sortField(order, kind)] ?? ''), id: doc.id as DocID };
}

export function toDriveEntry(
  runtime: DriveRuntime,
  kind: DriveItemKind,
  doc: Record<string, unknown>,
): DriveEntry {
  const rawName = kind === 'artifact' ? doc.title : doc.name;

  return {
    kind,
    id: doc.id as DocID,
    name: String(rawName ?? '').trim() || (kind === 'artifact' ? 'Untitled' : ''),
    ...(kind === 'file'
      ? {
          mimeType: (doc.mimeType as string | null | undefined) ?? null,
          filesize: (doc.filesize as number | null | undefined) ?? null,
          ...(typeof doc.url === 'string' ? { url: doc.url } : {}),
        }
      : {}),
    ...(kind === 'artifact'
      ? {
          artifactKind: typeof doc.kind === 'string' ? doc.kind : null,
          artifactChat: relationId(doc.chat) ?? null,
          preview: extractArtifactPreview(String(doc.kind ?? ''), doc.content),
        }
      : {}),
    owner: relationId(doc.owner) ?? null,
    parent: parentOf(runtime, doc) ?? null,
    updatedAt: String(doc.updatedAt ?? ''),
    deletedAt: (doc.deletedAt as string | null | undefined) ?? null,
  };
}

async function entries(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  rows: readonly Row[],
): Promise<DriveEntry[]> {
  const items = rows.map(({ kind, doc }) => ({ kind, id: doc.id as DocID }));
  const [marks, editable] = await Promise.all([
    marksFor(req, items),
    editableItems(runtime, req, items),
  ]);

  return rows.map(({ kind, doc }) => {
    const key = `${kind}:${String(doc.id)}`;
    const mark = marks.get(key);

    return {
      ...toDriveEntry(runtime, kind, doc),
      canEdit: editable.has(key),
      starred: mark?.starred === true,
      openedAt: mark?.openedAt ?? null,
    };
  });
}

function typeClause(kind: DriveItemKind, type: DriveTypeFilter): Where | false | undefined {
  if (type === 'all') return undefined;

  if (type === 'file') return kind === 'file' ? undefined : false;

  if (type === 'image') return kind === 'file' ? { mimeType: { like: 'image/' } } : false;

  if (type === 'pdf') return kind === 'file' ? { mimeType: { equals: 'application/pdf' } } : false;

  if (type === 'artifact') return kind === 'artifact' ? undefined : false;

  return kind === 'artifact' ? { kind: { equals: type.slice('artifact:'.length) } } : false;
}

async function markedRows(
  { query: { q, type }, req, runtime }: Browse,
  view: 'recent' | 'starred',
): Promise<Row[]> {
  const marks = await markedItems(req, view);
  const found = new Map<string, Record<string, unknown>>();

  for (const kind of activeKinds(runtime)) {
    const ids = marks.filter((mark) => mark.kind === kind).map(({ item }) => item);

    if (ids.length === 0) continue;

    const filters: Where[] = [{ id: { in: ids } }];

    if (q) filters.push({ [nameField(kind)]: { like: q } });

    const typeWhere = typeClause(kind, type);

    if (typeWhere === false) continue;

    if (typeWhere) filters.push(typeWhere);

    const { docs } = await req.frogbot.find({
      collection: collectionOf(runtime, kind),
      where: filters.length === 1 ? filters[0] : { and: filters },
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

function scope(
  { me, query: { folder, q, type, view }, runtime }: Browse,
  kind: DriveItemKind,
): Where[] | false {
  const typeWhere = typeClause(kind, type);

  if (typeWhere === false) return false;

  const matches: Where[] = [
    ...(q ? [{ [nameField(kind)]: { like: q } }] : []),
    ...(typeWhere ? [typeWhere] : []),
  ];

  if (view === 'trash') return [...matches, { deletedAt: { exists: true } }, ownerFilter(me, kind)];

  if (view === 'shared') {
    return [
      ...matches,
      { owner: { not_equals: me } },
      {
        or: [
          { viewers: { in: [me] } },
          { editors: { in: [me] } },
          { everyone: { in: ['view', 'edit'] } },
        ],
      },
    ];
  }

  if (folder !== undefined) return [...matches, { [runtime.folderField]: { equals: folder } }];

  if (q || type !== 'all') {
    return view === 'yours' ? [...matches, ownerFilter(me, kind)] : matches;
  }

  const atRoot: Where = { [runtime.folderField]: { exists: false } };

  return view === 'all' ? [atRoot] : [atRoot, ownerFilter(me, kind)];
}

async function fetchRows(browse: Browse, from: Cursor | undefined, count: number): Promise<Row[]> {
  const {
    query: { kind: only, order, view },
    req,
    runtime,
  } = browse;

  const start = from ? DRIVE_KINDS.indexOf(from.kind) : 0;
  const sign = order.descending ? '-' : '';
  const rows: Row[] = [];

  for (const kind of activeKinds(runtime)) {
    if (rows.length >= count) break;

    if ((only && only !== kind) || DRIVE_KINDS.indexOf(kind) < start) continue;

    const filters = scope(browse, kind);

    if (filters === false) continue;

    const field = sortField(order, kind);

    if (from?.kind === kind) filters.push(after(field, order, from));

    const { docs } = await req.frogbot.find({
      collection: collectionOf(runtime, kind),
      ...(filters.length > 0 ? { where: { and: filters } } : {}),
      sort: [`${sign}${field}`, `${sign}id`],
      limit: count - rows.length,
      depth: 0,
      trash: view === 'trash',
      overrideAccess: false,
      req,
    });

    rows.push(...docs.map((doc) => ({ kind, doc })));
  }

  return rows;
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

async function trashPage(browse: Browse): Promise<Page> {
  const { limit, order } = browse.query;
  const rows: Row[] = [];
  let from = browse.query.cursor;
  let passed: Row | undefined;

  for (;;) {
    const batch = await fetchRows(browse, from, TRASH_BATCH);
    const tops = new Set(await trashTops(browse.runtime, browse.req, batch));

    for (const row of batch) {
      if (tops.has(row)) {
        if (rows.length === limit) return { rows, next: passed };

        rows.push(row);
      }

      passed = row;
    }

    if (batch.length < TRASH_BATCH || !passed) return { rows };

    from = cursorOf(order, passed);
  }
}

async function livePage(browse: Browse): Promise<Page> {
  const { cursor, limit } = browse.query;
  const rows = await fetchRows(browse, cursor, limit + 1);

  return rows.length > limit ? { rows: rows.slice(0, limit), next: rows[limit - 1] } : { rows };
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
 * `GET /api/drive/browse`: a folder's child folders, files and artifacts as one sorted page of up
 * to 50, with the breadcrumb of the folders above it the person can open.
 * - `view=all` lists top-level items the person can read (yours, shared, artifacts, visible uploads)
 * - `view=yours` (or unset) lists what the person owns at the root
 * - `view=shared`, `recent`, `starred`, `trash` filter accordingly
 * - `type` narrows to `image`, `pdf`, `file`, `artifact` or `artifact:<slug>` (across Drive at root)
 */
export function browseEndpoint(runtime: DriveRuntime): Endpoint {
  return {
    path: '/drive/browse',
    method: 'get',
    handler: async (req) => {
      try {
        requireUser(req);

        const query = readQuery(req.searchParams);
        const { folder, order, view } = query;
        const me = (req.user as { id: DocID }).id;
        const browse: Browse = { runtime, req, me, query };

        if (view === 'recent' || view === 'starred') {
          const result: DriveBrowseResult = {
            breadcrumb: [],
            items: await entries(runtime, req, await markedRows(browse, view)),
            nextCursor: null,
          };

          return Response.json(result);
        }

        if (folder !== undefined) {
          await req.frogbot.findByID({
            collection: runtime.foldersSlug,
            id: folder,
            depth: 0,
            trash: view === 'trash',
            overrideAccess: false,
            req,
          });
        }

        const { next, rows } = await (view === 'trash' ? trashPage(browse) : livePage(browse));

        const result: DriveBrowseResult = {
          breadcrumb: folder === undefined ? [] : await breadcrumb(runtime, req, folder),
          items: await entries(runtime, req, rows),
          nextCursor: next ? encodeCursor(cursorOf(order, next)) : null,
        };

        return Response.json(result);
      } catch (error) {
        return failure(req, error);
      }
    },
  };
}

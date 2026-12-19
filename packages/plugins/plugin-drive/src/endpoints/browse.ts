import type { DocID, Endpoint, FrogBotRequest } from 'frogbot';
import type { Where } from 'payload';

import { ownerFilter } from '../access.js';
import { extractArtifactPreview } from '../artifacts.js';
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
import type { DriveBrowseResult, DriveEntry, DriveItemKind, DriveView } from '../types.js';
import { failure, isDocID, isRecord, requireUser } from './shared.js';

export const BROWSE_PAGE = 50;

const TRASH_BATCH = 200;

type SortKey = 'name' | 'updatedAt';

type Cursor = { kind: DriveItemKind; value: string; id: DocID };

type Order = { key: SortKey; descending: boolean };

const SORTS = new Set(['name', '-name', 'updatedAt', '-updatedAt']);

const VIEWS = new Set<string>(['all', 'yours', 'shared', 'recent', 'starred', 'trash']);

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
      (parsed.kind === 'file' || parsed.kind === 'folder' || parsed.kind === 'artifact') &&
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

function nameField(kind: DriveItemKind): string {
  return kind === 'artifact' ? 'title' : 'name';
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
  const field = order.key === 'name' ? nameField(kind) : 'updatedAt';
  const sign = order.descending ? '-' : '';
  const whereParts = cursor ? [...base, after(field, order, cursor)] : base;
  const { docs } = await req.frogbot.find({
    collection: collectionOf(runtime, kind),
    ...(whereParts.length > 0 ? { where: { and: whereParts } } : {}),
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

async function markedRows(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  view: 'recent' | 'starred',
  q: string,
  typeFilter: string | null,
): Promise<Row[]> {
  const marks = await markedItems(req, view);
  const found = new Map<string, Record<string, unknown>>();

  for (const kind of activeKinds(runtime)) {
    const ids = marks.filter((mark) => mark.kind === kind).map(({ item }) => item);

    if (ids.length === 0) continue;

    const filters: Where[] = [{ id: { in: ids } }];

    if (q) filters.push({ [nameField(kind)]: { like: q } });

    const typeWhere = typeClause(kind, typeFilter);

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

function typeClause(kind: DriveItemKind, type: string | null): Where | false | undefined {
  if (!type || type === 'all') return undefined;

  if (type === 'file') return kind === 'file' ? undefined : false;

  if (type === 'image') return kind === 'file' ? { mimeType: { like: 'image/' } } : false;

  if (type === 'pdf') return kind === 'file' ? { mimeType: { equals: 'application/pdf' } } : false;

  if (type === 'artifact') return kind === 'artifact' ? undefined : false;

  if (type.startsWith('artifact:')) {
    const slug = type.slice('artifact:'.length);

    return kind === 'artifact' ? { kind: { equals: slug } } : false;
  }

  return undefined;
}

function validType(value: string | null): boolean {
  if (
    !value ||
    value === 'all' ||
    value === 'file' ||
    value === 'image' ||
    value === 'pdf' ||
    value === 'artifact'
  ) {
    return true;
  }

  return /^artifact:[a-z0-9][a-z0-9_-]{0,63}$/i.test(value);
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

const KIND_ORDER: readonly DriveItemKind[] = ['folder', 'file', 'artifact'];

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

        const params = req.searchParams;
        const folderParam = params.get('folder');
        const folder = folderParam ? folderParam : undefined;
        const sort = params.get('sort') ?? 'name';
        const q = params.get('q')?.trim().slice(0, 200) ?? '';
        const viewParam = params.get('view');
        const only = params.get('kind');
        const typeParam = params.get('type');

        if (only !== null && only !== 'file' && only !== 'folder' && only !== 'artifact') {
          throw driveError('drive.invalid', 'Kind file, folder or artifact.');
        }

        if (viewParam !== null && !VIEWS.has(viewParam)) {
          throw driveError('drive.invalid', 'View all, yours, shared, recent, starred or trash.');
        }

        if (!validType(typeParam)) {
          throw driveError(
            'drive.invalid',
            'Type all, file, image, pdf, artifact or artifact:<slug>.',
          );
        }

        const view = (viewParam ?? undefined) as DriveView | undefined;
        const trash = view === 'trash';
        const me = (req.user as { id: DocID }).id;

        if (view === 'recent' || view === 'starred') {
          const result: DriveBrowseResult = {
            breadcrumb: [],
            items: await entries(runtime, req, await markedRows(runtime, req, view, q, typeParam)),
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

        const sharedWithMe: Where[] = [
          { owner: { not_equals: me } },
          {
            or: [
              { viewers: { in: [me] } },
              { editors: { in: [me] } },
              { everyone: { in: ['view', 'edit'] } },
            ],
          },
        ];

        const filteringByType = Boolean(typeParam && typeParam !== 'all');

        const scope = (kind: DriveItemKind): Where[] | false => {
          const typeWhere = typeClause(kind, typeParam);

          if (typeWhere === false) return false;

          const extra: Where[] = [
            ...(q ? [{ [nameField(kind)]: { like: q } }] : []),
            ...(typeWhere ? [typeWhere] : []),
          ];

          if (trash) return [...extra, { deletedAt: { exists: true } }, ownerFilter(me, kind)];

          if (view === 'shared') return [...extra, ...sharedWithMe];

          if ((q || filteringByType) && folder === undefined) {
            return view === 'yours' ? [...extra, ownerFilter(me, kind)] : extra;
          }

          if (folder !== undefined) {
            return [...extra, { [runtime.folderField]: { equals: folder } }];
          }

          if (view === 'all') {
            return [...extra, { [runtime.folderField]: { exists: false } }];
          }

          return [...extra, { [runtime.folderField]: { exists: false } }, ownerFilter(me, kind)];
        };

        const kindsToQuery = activeKinds(runtime).filter((kind) => !only || only === kind);

        const fetchRows = async (from: Cursor | undefined, count: number): Promise<Row[]> => {
          const rows: Row[] = [];
          const startIdx = from ? KIND_ORDER.indexOf(from.kind) : 0;

          for (const kind of kindsToQuery) {
            if (rows.length >= count) break;

            if (KIND_ORDER.indexOf(kind) < startIdx) continue;

            const base = scope(kind);

            if (base === false) continue;

            const docs = await page({
              runtime,
              req,
              kind,
              base,
              order,
              cursor: from?.kind === kind ? from : undefined,
              limit: count - rows.length,
              trash,
            });

            rows.push(...docs.map((doc) => ({ kind, doc })));
          }

          return rows;
        };

        const cursorOf = ({ kind, doc }: Row): Cursor => ({
          kind,
          value: String(doc[order.key === 'name' ? nameField(kind) : 'updatedAt'] ?? ''),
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

import type { DocID, Endpoint, FrogBotRequest } from 'frogbot';
import type { Where } from 'payload';

import { driveError } from '../errors.js';
import { type DriveRuntime, parentOf, relationId } from '../runtime.js';
import type { DriveBrowseResult, DriveEntry, DriveItemKind } from '../types.js';
import { failure, isDocID, isRecord, requireUser } from './shared.js';

export const BROWSE_PAGE = 50;

type SortKey = 'name' | 'updatedAt';

type Cursor = { kind: DriveItemKind; value: string; id: DocID };

type Order = { key: SortKey; descending: boolean };

const SORTS = new Set(['name', '-name', 'updatedAt', '-updatedAt']);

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

function nameField(kind: DriveItemKind): string {
  return kind === 'folder' ? 'name' : 'filename';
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

function toEntry(kind: DriveItemKind, doc: Record<string, unknown>): DriveEntry {
  return {
    kind,
    id: doc.id as DocID,
    name: String(doc[nameField(kind)] ?? ''),
    ...(kind === 'file'
      ? {
          mimeType: (doc.mimeType as string | null | undefined) ?? null,
          filesize: (doc.filesize as number | null | undefined) ?? null,
        }
      : {}),
    owner: relationId(doc.owner) ?? null,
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
 * 50, with the breadcrumb of the folders above it the person can open. `q` matches names across
 * Drive, `view=trash` lists trashed items, and `cursor` continues from the last page.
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
        const trash = params.get('view') === 'trash';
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

        const scope = (kind: DriveItemKind): Where[] => {
          if (trash) return [{ deletedAt: { exists: true } }];

          const named: Where[] = q ? [{ [nameField(kind)]: { like: q } }] : [];

          if (q && folder === undefined) return named;

          return [
            ...named,
            folder === undefined
              ? { [runtime.folderField]: { exists: false } }
              : { [runtime.folderField]: { equals: folder } },
          ];
        };

        const rows: { kind: DriveItemKind; doc: Record<string, unknown> }[] = [];

        if (!cursor || cursor.kind === 'folder') {
          const folders = await page({
            runtime,
            req,
            kind: 'folder',
            base: scope('folder'),
            order,
            cursor,
            limit: limit + 1,
            trash,
          });

          rows.push(...folders.map((doc) => ({ kind: 'folder' as const, doc })));
        }

        if (rows.length <= limit) {
          const files = await page({
            runtime,
            req,
            kind: 'file',
            base: scope('file'),
            order,
            cursor: cursor?.kind === 'file' ? cursor : undefined,
            limit: limit + 1 - rows.length,
            trash,
          });

          rows.push(...files.map((doc) => ({ kind: 'file' as const, doc })));
        }

        const shown = rows.slice(0, limit);
        const last = shown.at(-1);
        const nextCursor =
          rows.length > limit && last
            ? encodeCursor({
                kind: last.kind,
                value: String(
                  last.doc[order.key === 'name' ? nameField(last.kind) : 'updatedAt'] ?? '',
                ),
                id: last.doc.id as DocID,
              })
            : null;

        const result: DriveBrowseResult = {
          breadcrumb: folder === undefined ? [] : await breadcrumb(runtime, req, folder),
          items: shown.map(({ kind, doc }) => toEntry(kind, doc)),
          nextCursor,
        };

        return Response.json(result);
      } catch (error) {
        return failure(req, error);
      }
    },
  };
}

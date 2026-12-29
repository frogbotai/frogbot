import type { DocID } from 'frogbot';

import type { DriveEntry, DriveItemKind } from './types.js';

/** A relationship's id, whether it holds the id or the populated document. */
export function relationId(value: unknown): DocID | undefined {
  if (typeof value === 'object' && value !== null && 'id' in value) {
    return relationId(value.id);
  }

  return typeof value === 'string' || typeof value === 'number' ? value : undefined;
}

/** A file, folder or artifact record as a row of Drive's list, the same on the server and in the browser. */
export function toDriveEntry(
  kind: DriveItemKind,
  doc: Record<string, unknown>,
  folderField: string,
): DriveEntry {
  const image = doc.thumbnailURL || doc.url;
  const rawName = kind === 'artifact' ? doc.title : doc.name;

  return {
    kind,
    id: doc.id as DocID,
    name: String(rawName ?? '').trim() || (kind === 'artifact' ? 'Untitled' : ''),
    ...(kind === 'file'
      ? {
          mimeType: typeof doc.mimeType === 'string' ? doc.mimeType : null,
          filesize: typeof doc.filesize === 'number' ? doc.filesize : null,
          ...(typeof image === 'string' ? { url: image } : {}),
        }
      : {}),
    ...(kind === 'artifact'
      ? {
          artifactKind: typeof doc.kind === 'string' ? doc.kind : null,
          artifactChat: relationId(doc.chat) ?? null,
        }
      : {}),
    owner: relationId(doc.owner) ?? null,
    parent: relationId(doc[folderField]) ?? null,
    updatedAt: String(doc.updatedAt ?? ''),
    deletedAt: typeof doc.deletedAt === 'string' ? doc.deletedAt : null,
  };
}

import type { DriveEntry, DriveItem } from '../types.js';
import type { DrivePerson, DriveSharedWith } from './adapter.js';

export type Json = Record<string, unknown>;

export function isJson(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function person(value: unknown): DrivePerson | undefined {
  if (typeof value === 'string' || typeof value === 'number') {
    return { id: value, label: 'Unknown' };
  }

  if (!isJson(value) || (typeof value.id !== 'string' && typeof value.id !== 'number')) {
    return undefined;
  }

  const label = [value.name, value.email].find((text) => typeof text === 'string' && text);

  return {
    id: value.id,
    label: typeof label === 'string' ? label : 'Unknown',
    ...(typeof value.email === 'string' ? { email: value.email } : {}),
  };
}

function people(value: unknown): DrivePerson[] {
  return Array.isArray(value)
    ? value.map(person).filter((found): found is DrivePerson => found !== undefined)
    : [];
}

export function sharedWith(doc: Json): DriveSharedWith {
  return {
    viewers: people(doc.viewers),
    editors: people(doc.editors),
    everyone: doc.everyone === 'view' || doc.everyone === 'edit' ? doc.everyone : null,
  };
}

export function toEntry(kind: DriveItem['kind'], doc: Json, folderField: string): DriveEntry {
  const parent = doc[folderField];
  const rawName = kind === 'artifact' ? doc.title : (doc.name ?? doc.filename);
  const chat = doc.chat;

  return {
    kind,
    id: doc.id as string | number,
    name: String(rawName ?? '').trim() || (kind === 'artifact' ? 'Untitled' : ''),
    mimeType: typeof doc.mimeType === 'string' ? doc.mimeType : null,
    filesize: typeof doc.filesize === 'number' ? doc.filesize : null,
    ...(typeof doc.url === 'string' ? { url: doc.url } : {}),
    ...(kind === 'artifact'
      ? {
          artifactKind: typeof doc.kind === 'string' ? doc.kind : null,
          artifactChat: (isJson(chat) ? chat.id : (chat ?? null)) as string | number | null,
        }
      : {}),
    owner: (isJson(doc.owner) ? doc.owner.id : doc.owner) as string | number | null,
    parent: (isJson(parent) ? parent.id : (parent ?? null)) as string | number | null,
    updatedAt: String(doc.updatedAt ?? ''),
    deletedAt: typeof doc.deletedAt === 'string' ? doc.deletedAt : null,
  };
}

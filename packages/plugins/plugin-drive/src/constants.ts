import type { DriveItemKind, DriveTypeFilter } from './types.js';

export const DRIVE_KINDS = ['folder', 'file', 'artifact'] as const;

export const DRIVE_VIEWS = ['all', 'yours', 'shared', 'recent', 'starred', 'trash'] as const;

export const DRIVE_SORTS = ['name', '-name', 'updatedAt', '-updatedAt'] as const;

export function isDriveKind(value: unknown): value is DriveItemKind {
  return DRIVE_KINDS.some((kind) => kind === value);
}

export function isDriveType(value: string): value is DriveTypeFilter {
  return (
    ['all', 'file', 'image', 'pdf', 'artifact'].includes(value) ||
    /^artifact:[a-z0-9][a-z0-9_-]{0,63}$/i.test(value)
  );
}

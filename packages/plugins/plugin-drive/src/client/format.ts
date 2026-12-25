import type { DriveEntry, DriveItem } from '../types.js';
import type { DriveDetails } from './adapter.js';

/** A stable key for an item, as `file:12` or `folder:7`. */
export function itemKey({ kind, id }: Pick<DriveItem, 'kind' | 'id'>): string {
  return `${kind}:${id}`;
}

export function toItem({ kind, id }: DriveEntry): DriveItem {
  return { kind, id };
}

/** Who owns an item, as `You` when it's `user`. */
export function ownerName(
  { owner, ownerLabel }: DriveDetails,
  user: string | number | undefined,
): string | undefined {
  return owner != null && String(owner) === String(user) ? 'You' : ownerLabel;
}

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

/** A file size such as `1.2 MB`. */
export function formatSize(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';

  let value = bytes;
  let unit = 0;

  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }

  return `${unit === 0 || value >= 10 ? Math.round(value) : value.toFixed(1)} ${UNITS[unit]}`;
}

/** A date as today's time, or a short date. */
export function formatDate(value: string | null | undefined, now = new Date()): string {
  if (!value) return '';

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return '';

  return date.toDateString() === now.toDateString()
    ? date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
      });
}

/** What kind of item a Drive entry is, in a word, for badges, columns and icons. */
export function fileKind(
  entry: Pick<DriveEntry, 'kind' | 'mimeType' | 'name' | 'artifactKind'>,
): string {
  if (entry.kind === 'folder') return 'Folder';

  if (entry.kind === 'artifact') {
    const slug = entry.artifactKind?.toLowerCase() ?? '';

    if (slug === 'slides') return 'Slides';
    if (slug === 'document') return 'Document';
    if (slug === 'page') return 'Page';
    if (slug) return slug.charAt(0).toUpperCase() + slug.slice(1);

    return 'Artifact';
  }

  const type = entry.mimeType ?? '';
  const name = entry.name.toLowerCase();

  if (type.startsWith('image/')) return 'Image';
  if (type.startsWith('video/')) return 'Video';
  if (type.startsWith('audio/')) return 'Audio';
  if (type === 'application/pdf') return 'PDF';
  if (type.includes('wordprocessingml') || name.endsWith('.docx')) return 'Word';
  if (type.includes('spreadsheetml') || name.endsWith('.xlsx') || type === 'text/csv') {
    return 'Spreadsheet';
  }

  if (type.includes('presentationml') || name.endsWith('.pptx')) return 'Slides';
  if (type === 'text/markdown' || name.endsWith('.md')) return 'Document';
  if (type.startsWith('text/')) return 'Text';

  return 'File';
}

/** The MIME type Drive's drag carries, so only Drive's own rows move on drop. */
export const DRAG_TYPE = 'application/x-frogbot-drive-items';

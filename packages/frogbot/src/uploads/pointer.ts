import type { FilePointerRole } from '@frogbotai/protocol';

export type { FilePointerRole };

const POINTER_ROLES: readonly FilePointerRole[] = ['asset', 'file'];

/** The id part of a pointer, as regex source. The one copy of the grammar: build any pointer regex from it. */
export const POINTER_ID_SOURCE = '[A-Za-z0-9_-]{1,64}';

const POINTER = new RegExp(`^(${POINTER_ROLES.join('|')}):(${POINTER_ID_SOURCE})$`);

/** A file named by its role instead of a collection slug, written as `asset:12` or `file:7`. */
export type FilePointer = { role: FilePointerRole; id: string };

const LOOKS_LIKE_POINTER = new RegExp(`^\\s*(${POINTER_ROLES.join('|')}):`, 'i');

/** Whether `value` is written as a pointer, well formed or not, so a bare ID is never misread. */
export function looksLikePointer(value: unknown): value is string {
  return typeof value === 'string' && LOOKS_LIKE_POINTER.test(value);
}

/** Parses `asset:<id>` or `file:<id>` and refuses anything else. */
export function parsePointer(value: unknown): FilePointer {
  const match = typeof value === 'string' ? POINTER.exec(value) : null;

  if (!match) {
    throw new Error(
      `[frogbot] '${String(value).slice(0, 80)}' is not a file pointer. Use asset:<id> or file:<id>.`,
    );
  }

  return { role: match[1] as FilePointerRole, id: match[2] };
}

export function formatPointer({
  role,
  id,
}: {
  role: FilePointerRole;
  id: string | number;
}): string {
  return formatted(`${role}:${id}`);
}

function formatted(value: string): string {
  parsePointer(value);

  return value;
}

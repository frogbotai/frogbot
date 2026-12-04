/** Which store a file pointer names: `asset` is a chat asset, `file` is the `file: true` collection. */
export type FilePointerRole = 'asset' | 'file';

/** A file named by its role instead of a collection slug, written as `asset:12` or `file:7`. */
export type FilePointer = { role: FilePointerRole; id: string };

const POINTER = /^(asset|file):([A-Za-z0-9_-]{1,64})$/;

/** Whether `value` is written as a pointer, well formed or not, so a bare ID is never misread. */
export function looksLikePointer(value: unknown): value is string {
  return typeof value === 'string' && /^\s*(asset|file):/i.test(value);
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

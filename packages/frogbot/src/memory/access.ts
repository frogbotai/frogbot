import type { MemoryAccess, MemoryAccessArgs } from './types.js';

export type MemoryOperationKind = 'read' | 'write';

/** `me` belongs to the signed-in person; shared scopes need the app's `access` function, and are refused without one. */
export async function mayAccessMemory({
  access,
  kind,
  ...args
}: MemoryAccessArgs & {
  access: MemoryAccess | undefined;
  kind: MemoryOperationKind;
}): Promise<boolean> {
  return args.scope === 'me' || (await access?.[kind]?.(args)) === true;
}

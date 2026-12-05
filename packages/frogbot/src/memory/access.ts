import { Forbidden } from 'payload';

import type { MemoryAdapter, MemoryTarget } from './types.js';

export type MemoryOperationKind = 'read' | 'write';

/** `me` belongs to the signed-in person; shared scopes need the app's `access` function, and are refused without one. */
export async function checkMemoryAccess({
  adapter,
  agent,
  kind,
  target: { req, scope, scopeId },
}: {
  adapter: MemoryAdapter;
  agent?: string;
  kind: MemoryOperationKind;
  target: MemoryTarget;
}): Promise<void> {
  if (scope === 'me') return;

  const allowed = await adapter.access?.[kind]?.({
    req,
    scope,
    scopeId,
    ...(agent === undefined ? {} : { agent }),
  });

  if (allowed !== true) throw new Forbidden(req.t);
}

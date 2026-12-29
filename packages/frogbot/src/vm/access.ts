import { Forbidden } from 'payload';

import type { FrogBotRequest } from '../types/request.js';
import type { VM, VMAdapter } from './types.js';

export type VMOperationKind = 'read' | 'write';

/** `collection:id` for a signed-in user, or `undefined` without one. */
export function userKey(user: FrogBotRequest['user']): string | undefined {
  if (!user || typeof user.collection !== 'string') return undefined;

  return `${user.collection}:${String(user.id)}`;
}

/** The owner always passes. Anyone else needs the app's `access` function, and is refused without one or a user. */
export async function checkVMAccess({
  adapter,
  kind,
  req,
  vm,
}: {
  adapter: VMAdapter;
  kind: VMOperationKind;
  req: FrogBotRequest;
  vm: VM;
}): Promise<void> {
  const key = userKey(req.user);

  if (key === undefined) throw new Forbidden(req.t);

  if (vm.owner && `${vm.owner.collection}:${vm.owner.id}` === key) return;

  const allowed = await adapter.access?.[kind]?.({ req, vm });

  if (allowed !== true) throw new Forbidden(req.t);
}

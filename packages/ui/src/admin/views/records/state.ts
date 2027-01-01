import type { ClientCollectionConfig } from 'payload';

import { getPath } from '../cells.js';

/** The checkbox field a collection marks done records with, from `admin.useAsDone`. */
export function getUseAsDone({ admin }: { admin?: { custom?: unknown } }): string | undefined {
  const custom = admin?.custom as { frogbot?: { useAsDone?: unknown } } | undefined;
  const useAsDone = custom?.frogbot?.useAsDone;

  return typeof useAsDone === 'string' ? useAsDone : undefined;
}

/** Whether the collection's records have VMs that are deleted with them, as chats do when the app has a `vm`. */
export function hasVMs(collectionConfig: ClientCollectionConfig | undefined): boolean {
  const frogbot = collectionConfig?.admin?.custom?.frogbot as { vms?: unknown } | undefined;

  return frogbot?.vms === true;
}

export function isRecordDone(row: Record<string, unknown>, useAsDone: string | undefined): boolean {
  return useAsDone ? getPath(row, useAsDone) === true : false;
}

/** The shared classes every view puts on a record: done, and selected while it's open in the panel. */
export function recordClassName({ done, selected }: { done: boolean; selected: boolean }): string {
  return ['fb-record', done && 'fb-record--done', selected && 'fb-record--selected']
    .filter(Boolean)
    .join(' ');
}

/** Whether a save's `updatedAt` is later than the one held, or nothing is held. */
export const isNewer = (updatedAt: unknown, held: unknown) =>
  typeof updatedAt === 'string' &&
  (typeof held !== 'string' || Date.parse(updatedAt) > Date.parse(held));

import type { RequestContext } from 'payload';

/** One write `publishChange` saw while a collector was on: the record before and as saved. */
export type CollectedChange = {
  collection: string;
  id: number | string;
  previousDoc: Record<string, unknown>;
  doc: Record<string, unknown>;
};

const KEY = 'frogbotChanges';

export function collectChange(context: RequestContext | undefined, change: CollectedChange): void {
  const list = context?.[KEY];

  if (Array.isArray(list)) list.push(change);
}

function merged(changes: CollectedChange[]): CollectedChange[] {
  const byRecord = new Map<string, CollectedChange>();

  for (const change of changes) {
    const key = `${change.collection}:${change.id}`;
    const first = byRecord.get(key);

    byRecord.set(key, first ? { ...first, doc: change.doc } : change);
  }

  return [...byRecord.values()];
}

/**
 * Runs `write` with the collector on `context`, and returns what it saved: per record, the
 * `previousDoc` of its first write and the `doc` of its last. Writes the app's hooks make during
 * `write` are collected too, so callers keep only the records they wrote.
 */
export async function collectChanges<T>(
  context: RequestContext,
  write: () => Promise<T>,
): Promise<{ result: T; changes: CollectedChange[] }> {
  const outer = context[KEY];
  const changes: CollectedChange[] = [];

  context[KEY] = changes;

  try {
    const result = await write();

    return { result, changes: merged(changes) };
  } finally {
    context[KEY] = outer;
  }
}

import { mentionsOf, newChipId } from '../shared.js';

type Node = Record<string, unknown>;

function keyOf({
  chipId,
  relationTo,
  value,
}: {
  chipId?: string;
  relationTo?: string;
  value: number | string;
}) {
  return `${chipId}\u0000${relationTo}\u0000${String(value)}`;
}

/** The node at `path` in a rich text value. */
export function nodeAt(value: unknown, path: (number | string)[]): Node | undefined {
  let node: unknown = value;

  for (const key of path) {
    if (!node || typeof node !== 'object') return undefined;

    node = (node as Record<number | string, unknown>)[key];
  }

  return node && typeof node === 'object' ? (node as Node) : undefined;
}

/**
 * Before a save: gives every chip without an id a new one, so content written through the API
 * gets ids too, and puts back the stored name of a chip saved by someone who saw "No access".
 * The name comes only from the field's previous value, matched by chip id and record, so a writer
 * can't learn the name of a record they can't read by saving an empty chip for it. A chip saved
 * before chips had ids is matched by its record alone.
 */
export function fillChips({ previousValue, value }: { previousValue: unknown; value: unknown }) {
  const stored = new Map<string, string>();

  for (const mention of mentionsOf(previousValue)) {
    const key = keyOf({ ...mention, chipId: mention.chipId ?? '' });

    if (mention.label && mention.kind === 'record' && !stored.has(key)) {
      stored.set(key, mention.label);
    }
  }

  for (const mention of mentionsOf(value)) {
    const node = nodeAt(value, mention.path);

    if (!node) continue;

    if (!mention.label && mention.kind === 'record') {
      const label =
        stored.get(keyOf({ ...mention, chipId: mention.chipId ?? '' })) ??
        stored.get(keyOf({ ...mention, chipId: '' }));

      if (label) node.label = label;
    }

    if (!mention.chipId) node.chipId = newChipId();
  }
}

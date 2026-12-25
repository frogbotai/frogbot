import type { Field } from './types.js';

/** `all`: every use of the block is inside a read-only container. `some`: only some uses are. */
export type BlockLock = 'all' | 'some';

const READ_ONLY_FIELD_PATH = '@frogbotai/ui/admin#ReadOnlyField';

const READ_ONLY_FIELD_TYPES = new Set<Field['type']>([
  'checkbox',
  'date',
  'email',
  'number',
  'radio',
  'relationship',
  'select',
  'text',
  'textarea',
]);

type ReadOnlyAdmin = {
  components?: { Field?: unknown };
  custom?: Record<string, unknown>;
  readOnly?: boolean;
};

function ownReadOnly(field: Field): boolean | undefined {
  return ('admin' in field ? (field.admin as ReadOnlyAdmin | undefined) : undefined)?.readOnly;
}

export function isLocked(field: Field, lockedParent: boolean): boolean {
  const readOnly = ownReadOnly(field);

  return readOnly === false ? false : lockedParent || readOnly === true;
}

export function withReadOnlyField(
  field: Field,
  { lock, lockedParent }: { lock?: BlockLock; lockedParent: boolean },
): Field {
  if (!READ_ONLY_FIELD_TYPES.has(field.type)) return field;

  if (lock === 'some' && ownReadOnly(field) === undefined) return field;

  const admin = ('admin' in field ? field.admin : undefined) as ReadOnlyAdmin | undefined;

  if (admin?.components?.Field !== undefined) return field;

  const custom = admin?.custom ?? {};
  const frogbot = custom.frogbot;
  const lockedByParent = lockedParent && ownReadOnly(field) === undefined;

  return {
    ...field,
    admin: {
      ...admin,
      components: { ...admin?.components, Field: READ_ONLY_FIELD_PATH },
      custom: {
        ...custom,
        frogbot: {
          ...(frogbot && typeof frogbot === 'object' ? frogbot : {}),
          ...(lockedByParent ? { lockedByParent: true } : {}),
          readOnlyField: true,
        },
      },
    },
  } as Field;
}

function collectBlockUses(
  fields: readonly Field[],
  lockedParent: boolean,
  visit: (slug: string, locked: boolean) => void,
) {
  for (const field of fields) {
    const locked = isLocked(field, lockedParent);

    if ('fields' in field && Array.isArray(field.fields)) {
      collectBlockUses(field.fields, locked, visit);
    }

    if (field.type === 'tabs') {
      for (const tab of field.tabs) collectBlockUses(tab.fields, locked, visit);
    }

    if (field.type === 'blocks') {
      for (const block of field.blocks) {
        if (typeof block === 'string') visit(block, locked);
        else collectBlockUses(block.fields, locked, visit);
      }
    }
  }
}

/**
 * Which config blocks are used under a read-only container. Payload hands a block's fields no
 * read-only flag from the parent, so a block locked everywhere carries the lock as a marker, and
 * one locked in some places only keeps Payload's own inputs, which take the flag in the browser.
 */
export function getBlockLocks({
  blocks = [],
  fieldLists,
}: {
  blocks?: readonly { fields: readonly Field[]; slug: string }[];
  fieldLists: readonly (readonly Field[])[];
}): Map<string, BlockLock> {
  const editable = new Set<string>();
  const locked = new Set<string>();
  const fieldsOf = new Map(blocks.map((block) => [block.slug, block.fields]));

  const visit = (slug: string, isLockedUse: boolean) => {
    const seen = isLockedUse ? locked : editable;

    if (seen.has(slug)) return;

    seen.add(slug);

    const fields = fieldsOf.get(slug);

    if (fields) collectBlockUses(fields, isLockedUse, visit);
  };

  for (const fields of fieldLists) collectBlockUses(fields, false, visit);

  return new Map([...locked].map((slug) => [slug, editable.has(slug) ? 'some' : 'all']));
}

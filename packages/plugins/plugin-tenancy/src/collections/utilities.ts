import type { CollectionConfig, Field, FrogBotRequest, Where } from 'frogbot';
import { formatLabels } from 'payload';

import type { TenancyResolvedOptions } from '../types.js';

export const never = () => false;

type AnyAccess = (args: never) => unknown;

type AccessArgs = { req: FrogBotRequest };

type Access = (args: AccessArgs) => unknown;

/** The tenants collection's singular label in lower case: "workspace" for `workspaces`. */
export function tenantNoun({ tenants, tenantsSlug }: TenancyResolvedOptions): string {
  const singular = tenants?.labels?.singular;

  return (
    typeof singular === 'string' ? singular : formatLabels(tenantsSlug).singular
  ).toLowerCase();
}

/** Combines two access results so both must pass: `false` beats everything, `true` gives way to a `Where`. */
export function bothAccess(a: unknown, b: unknown): boolean | Where {
  if (!a || !b) return false;
  if (a === true) return b === true ? true : (b as Where);
  if (b === true) return a as Where;

  return { and: [a as Where, b as Where] };
}

/** An access function that passes only when both pass, running `first` before `second`. */
export function andAccess(first: AnyAccess, second: AnyAccess): AnyAccess {
  return async (args: AccessArgs) => {
    const a = await (first as Access)(args);
    if (!a) return false;

    return bothAccess(a, await (second as Access)(args));
  };
}

const fieldKey = (field: Field) =>
  'name' in field && field.name ? field.name : JSON.stringify(field);

const pick = (field: Field, key: 'admin' | 'label'): Record<string, unknown> =>
  key in field ? { [key]: (field as Record<string, unknown>)[key] } : {};

function mergeFields(
  base: Field[],
  extra: Field[] = [],
  trailing: Field[] = [],
  reserved: string[] = [],
): Field[] {
  const fields = new Map<string, Field>();

  for (const field of base) fields.set(fieldKey(field), field);

  for (const field of extra) {
    const key = fieldKey(field);
    const mine = fields.get(key);

    if (mine && reserved.includes(key)) {
      const admin = {
        ...('admin' in field ? field.admin : {}),
        ...('admin' in mine ? mine.admin : {}),
      };

      fields.set(key, {
        ...mine,
        ...pick(mine, 'label'),
        ...pick(field, 'label'),
        ...(Object.keys(admin).length ? { admin } : {}),
      } as Field);

      continue;
    }

    fields.set(key, field);
  }

  for (const field of trailing) {
    if (!fields.has(fieldKey(field))) fields.set(fieldKey(field), field);
  }

  return [...fields.values()];
}

function mergeHooks(
  base: CollectionConfig['hooks'] = {},
  extra: CollectionConfig['hooks'] = {},
): CollectionConfig['hooks'] {
  const hooks: Record<string, unknown[]> = { ...base };

  for (const [name, list] of Object.entries(extra)) {
    hooks[name] = [...(hooks[name] ?? []), ...(list as unknown[])];
  }

  return hooks as CollectionConfig['hooks'];
}

function mergeAccess(
  base: CollectionConfig['access'] = {},
  extra: CollectionConfig['access'] = {},
): CollectionConfig['access'] {
  const access: Record<string, AnyAccess | undefined> = { ...base };

  for (const [operation, theirs] of Object.entries(extra) as [string, AnyAccess | undefined][]) {
    const mine = access[operation];
    access[operation] = mine && theirs ? andAccess(mine, theirs) : (theirs ?? mine);
  }

  return access;
}

/**
 * The plugin's collection with the app's additions: fields added, `reserved` fields kept, hooks after the plugin's,
 * access ANDed with the plugin's and indexes added, so no option can drop a lock or a unique index.
 */
export function mergeCollection(
  base: CollectionConfig,
  extra: Partial<CollectionConfig> = {},
  trailingFields: Field[] = [],
  reserved: string[] = [],
): CollectionConfig {
  return {
    ...base,
    ...extra,
    slug: base.slug,
    admin: { ...base.admin, ...extra.admin },
    access: mergeAccess(base.access, extra.access),
    hooks: mergeHooks(base.hooks, extra.hooks),
    indexes: [...(base.indexes ?? []), ...(extra.indexes ?? [])],
    fields: mergeFields(base.fields, extra.fields, trailingFields, reserved),
  };
}

import type {
  ClientField,
  Data,
  DocumentPreferences,
  FormState,
  SanitizedCollectionPermission,
  SanitizedFieldPermissions,
} from 'payload';
import { formatAdminURL } from 'payload/shared';

import { getPath, setPath } from '../../cells.js';
import { mergePatch } from '../../records/saveQueue.js';
import { isDateMenuField } from './DateMenu.client.js';
import { isOptionField } from './OptionMenu.client.js';

export function cellPaths(field: ClientField, path: string): string[] {
  return field.type === 'date' && field.timezone ? [path, `${path}_tz`] : [path];
}

export function valuesAt(data: Data | undefined, paths: string[]): Data {
  return paths.reduce<Data>(
    (patch, path) => mergePatch(patch, setPath(path, data ? (getPath(data, path) ?? null) : null)),
    {},
  );
}

export function pickPaths(state: FormState, paths: string[]): FormState {
  return Object.fromEntries(
    Object.entries(state).filter(([key]) =>
      paths.some((path) => key === path || key.startsWith(`${path}.`)),
    ),
  );
}

export function fieldPermissionsAt(
  permissions: SanitizedCollectionPermission | undefined,
  parentPath: string,
): SanitizedFieldPermissions | Record<string, SanitizedFieldPermissions> {
  let fields: SanitizedCollectionPermission['fields'] | true | undefined = permissions?.fields;

  for (const name of parentPath ? parentPath.split('.') : []) {
    if (fields === true || fields === undefined) break;
    const step = fields[name];

    fields = step === true ? true : step?.fields;
  }

  return fields ?? true;
}

export function typeInto(input: HTMLInputElement | HTMLTextAreaElement, text: string) {
  const prototype =
    input instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;

  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(input, text);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

export function fieldError(state: FormState, paths: string[]): string | undefined {
  for (const path of paths) {
    const message = state[path]?.errorMessage;

    if (message) return message;
  }

  return undefined;
}

export function menuKind(field: ClientField): 'date' | 'option' | undefined {
  if (isDateMenuField(field)) return 'date';

  return isOptionField(field) ? 'option' : undefined;
}

export type PrimeDocPreferencesProps = {
  apiRoute: string;
  collectionSlug: string;
  id: string;
  signal: AbortSignal;
  syncPreference: (key: string, value: DocumentPreferences | null) => void;
};

/**
 * Loads the record's document preferences and hands them to Payload's preference cache, so the
 * cell's form never fetches them itself. Payload's own fetch never settles when the network fails,
 * which would hold the form's request queue, and every save after it, forever. This one rejects.
 */
export async function primeDocPreferences({
  apiRoute,
  collectionSlug,
  id,
  signal,
  syncPreference,
}: PrimeDocPreferencesProps): Promise<DocumentPreferences> {
  const key = `collection-${collectionSlug}-${id}`;
  const response = await fetch(formatAdminURL({ apiRoute, path: `/payload-preferences/${key}` }), {
    credentials: 'include',
    signal,
  });

  const value =
    response.status === 200
      ? (((await response.json()) as { value?: DocumentPreferences }).value ?? null)
      : null;

  syncPreference(key, value);

  return value ?? { fields: {} };
}

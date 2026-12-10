import type {
  ClientField,
  Data,
  DocumentPreferences,
  FormState,
  SanitizedCollectionPermission,
  SanitizedFieldPermissions,
} from 'payload';
import { formatAdminURL } from 'payload/shared';

import { getFieldKind } from '../../../fields/kind.js';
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

const INSTANT_TYPES = new Set(['date', 'email', 'number', 'radio', 'select', 'text', 'textarea']);

/**
 * Whether the row's own value is all a cell editor needs: a plain text, number, email, date, select
 * or radio field, or a single relationship, with Payload's own field component. Anything else, such
 * as a FrogBot field kind or a custom `Field`, loads the record first.
 */
export function isInstantField(field: ClientField): boolean {
  const components: unknown = (field.admin as { components?: unknown } | undefined)?.components;

  if ((components as { Field?: unknown } | undefined)?.Field || getFieldKind(field)) return false;
  if ('hasMany' in field && field.hasMany === true) return false;

  if (field.type === 'relationship') {
    return typeof (field as { relationTo?: unknown }).relationTo === 'string';
  }

  return INSTANT_TYPES.has(field.type);
}

/** A cell editor's form, built from the row's own values at the cell's paths. */
export function rowFormState(values: Data, paths: string[]): { data: Data; state: FormState } {
  let data: Data = {};
  const state: FormState = {};

  for (const path of paths) {
    const value = Object.hasOwn(values, path) ? (values[path] as unknown) : null;

    data = mergePatch(data, setPath(path, value));
    state[path] = { initialValue: value, passesCondition: true, valid: true, value };
  }

  return { data, state };
}

/**
 * Sends a cell's save as its own multipart `PATCH`, the body Payload's form sends, rather than
 * through the form's request queue, which a form-state refresh lost while offline can hold so a
 * Retry never goes out. Resolves `undefined` when the request never reached the server.
 */
export function patchCell(
  action: string,
  language: string,
  data: Record<string, unknown>,
): Promise<Response | undefined> {
  const body = new FormData();

  body.set('_payload', JSON.stringify(data));

  return fetch(action, {
    body,
    credentials: 'include',
    headers: { 'Accept-Language': language },
    method: 'PATCH',
  }).catch(() => undefined);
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

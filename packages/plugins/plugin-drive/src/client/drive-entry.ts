import type { DrivePerson, DriveSharedWith } from './adapter.js';

export type Json = Record<string, unknown>;

export function isJson(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function person(value: unknown): DrivePerson | undefined {
  if (typeof value === 'string' || typeof value === 'number') {
    return { id: value, label: 'Unknown' };
  }

  if (!isJson(value) || (typeof value.id !== 'string' && typeof value.id !== 'number')) {
    return undefined;
  }

  const label = [value.name, value.email].find((text) => typeof text === 'string' && text);

  return {
    id: value.id,
    label: typeof label === 'string' ? label : 'Unknown',
    ...(typeof value.email === 'string' ? { email: value.email } : {}),
  };
}

function people(value: unknown): DrivePerson[] {
  return Array.isArray(value)
    ? value.map(person).filter((found): found is DrivePerson => found !== undefined)
    : [];
}

export function sharedWith(doc: Json): DriveSharedWith {
  return {
    viewers: people(doc.viewers),
    editors: people(doc.editors),
    everyone: doc.everyone === 'view' || doc.everyone === 'edit' ? doc.everyone : null,
  };
}

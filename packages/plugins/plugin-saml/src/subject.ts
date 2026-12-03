import type { Field, FrogBotRequest } from 'frogbot';

import { samlError } from './errors.js';

/** The user field that holds each linked IdP subject. */
export const SUBJECTS_FIELD = 'samlSubjects';

type SubjectRow = { id?: string; provider?: unknown; subject?: unknown };

const never = () => false;

/**
 * The read-only list of linked IdP subjects. Nobody can set or clear a row through the API, only
 * the plugin and the Local API with `overrideAccess`, so no one can lock another person out.
 */
export const subjectsField: Field = {
  name: SUBJECTS_FIELD,
  type: 'array',
  label: 'SAML identities',
  access: { create: never, update: never },
  custom: { 'plugin-saml': SUBJECTS_FIELD },
  admin: { readOnly: true, position: 'sidebar', initCollapsed: true },
  fields: [
    { name: 'provider', type: 'text', required: true },
    { name: 'subject', type: 'text', required: true, index: true },
  ],
};

/** True when `field` is the plugin's own subjects field, even after another plugin copied it. */
export const isSubjectsField = (field: Field): boolean =>
  field.custom?.['plugin-saml'] === SUBJECTS_FIELD;

/**
 * The field stored as the user's `samlSubjects`: a top-level field, or one inside a row,
 * collapsible, unnamed group or unnamed tab, which store their fields at the top level too.
 */
export function findSubjectsField(fields: readonly Field[]): Field | undefined {
  for (const field of fields) {
    if ('name' in field && field.name) {
      if (field.name === SUBJECTS_FIELD) return field;
      continue;
    }

    const nested =
      field.type === 'tabs'
        ? field.tabs.flatMap((tab) => ('name' in tab && tab.name ? [] : tab.fields))
        : 'fields' in field &&
            (field.type === 'row' || field.type === 'collapsible' || field.type === 'group')
          ? field.fields
          : [];

    const found = findSubjectsField(nested);
    if (found) return found;
  }

  return undefined;
}

const rowsOf = (user: Record<string, unknown>): SubjectRow[] =>
  Array.isArray(user[SUBJECTS_FIELD]) ? (user[SUBJECTS_FIELD] as SubjectRow[]) : [];

/**
 * Throws `saml.subject-mismatch` when a user other than the one with `email` already holds this
 * provider's subject, before any user is resolved or created.
 */
export async function assertSubjectFree({
  req,
  collection,
  provider,
  subject,
  email,
}: {
  req: FrogBotRequest;
  collection: string;
  provider: string;
  subject: string;
  email: string;
}): Promise<void> {
  const { docs } = await req.frogbot.find({
    collection,
    where: { [`${SUBJECTS_FIELD}.subject`]: { equals: subject } },
    overrideAccess: true,
    showHiddenFields: true,
    depth: 0,
    limit: 0,
    pagination: false,
    req,
  });

  const held = docs.some(
    (user: Record<string, unknown>) =>
      String(user.email ?? '').toLowerCase() !== email &&
      rowsOf(user).some((row) => row.provider === provider && row.subject === subject),
  );

  if (held) throw samlError('saml.subject-mismatch');
}

/** Refuses a user linked to a different subject for this provider, and links one with none. */
export async function pinSubject({
  req,
  collection,
  provider,
  subject,
  user,
}: {
  req: FrogBotRequest;
  collection: string;
  provider: string;
  subject: string;
  user: Record<string, unknown> & { id: string | number };
}): Promise<void> {
  const rows = rowsOf(user);
  const linked = rows.filter((row) => row.provider === provider);

  if (linked.some((row) => row.subject !== subject)) throw samlError('saml.subject-mismatch');
  if (linked.length) return;

  await req.frogbot.update({
    collection,
    id: user.id,
    data: { [SUBJECTS_FIELD]: [...rows, { provider, subject }] },
    overrideAccess: true,
    depth: 0,
    req,
  });
}

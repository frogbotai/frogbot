import type { CollectionView } from 'frogbot';
import type { FlattenedField, SelectType } from 'payload';

import { STAMPS } from '../../fields/formatRecordDate.js';

/**
 * A field a row shows beside its title: a single relationship as the name of what it points to,
 * right after the title, or a select as a pill or a number in a fixed column.
 */
export type RowFact = { field: FlattenedField; kind: RowFactKind };

/** How a row shows a fact. */
export type RowFactKind = 'number' | 'relationship' | 'select';

/** The most facts a row shows after its title. */
export const MAX_ROW_FACTS = 3;

function factKind(field: FlattenedField | undefined): RowFactKind | undefined {
  if (!field || ('hasMany' in field && field.hasMany)) return undefined;
  if (field.type === 'select' || field.type === 'number') return field.type;
  if (field.type === 'relationship' && typeof field.relationTo === 'string') return 'relationship';

  return undefined;
}

/** Whether the widget's sort field is a date, which the row shows on the right. No sort field means `updatedAt`. */
export function isDateSort({
  fields,
  sortField,
}: {
  fields: FlattenedField[];
  sortField?: string;
}): boolean {
  if (!sortField || STAMPS.has(sortField)) return true;

  return fields.find(({ name }) => name === sortField)?.type === 'date';
}

/**
 * The facts a dashboard row shows beside its title, the way Linear and Asana rows show a project,
 * a status and one number. A widget's own `fields` choose them, in order. Without them the row
 * takes the first single relationship, the first select and the first number from the collection's
 * list view (else its first view with columns); a select or number sort field comes first, so a
 * list sorted by amount shows the amount. The title and a date sort field are skipped: the row
 * already shows them. Only single relationships to one collection, single selects and numbers can
 * be facts.
 */
export function pickRowFacts({
  fields,
  names: chosen,
  sortField,
  titleField,
  views,
}: {
  fields: FlattenedField[];
  /** The widget's `data.fields`. */
  names?: string[];
  sortField?: string;
  titleField: string;
  views: Pick<CollectionView, 'defaultFields' | 'type'>[];
}): RowFact[] {
  const byName = (name: string) => fields.find((candidate) => candidate.name === name);

  if (chosen?.length) {
    const facts: RowFact[] = [];

    for (const name of new Set(chosen)) {
      const field = byName(name);
      const kind = name === titleField ? undefined : factKind(field);

      if (field && kind) facts.push({ field, kind });
    }

    return facts.slice(0, MAX_ROW_FACTS);
  }

  const withFields = views.filter((view) => view.defaultFields?.length);
  const columns =
    (withFields.find((view) => view.type === 'list') ?? withFields[0])?.defaultFields ?? [];

  const dateSort = isDateSort({ fields, sortField });
  const candidates = [...(sortField && !dateSort ? [sortField] : []), ...columns]
    .filter((name) => name !== titleField && !(dateSort && name === sortField))
    .map(byName);

  const facts: RowFact[] = [];

  for (const kind of ['relationship', 'select', 'number'] as const) {
    const field = candidates.find((candidate) => factKind(candidate) === kind);

    if (field) facts.push({ field, kind });
  }

  return facts;
}

/**
 * The fields a row reads: its title, its facts, its date and its done flag. Selecting only these
 * keeps `depth: 1` from populating relationships the row doesn't show.
 */
export function rowSelect({
  facts,
  sortField,
  timeZoneField,
  titleField,
  useAsDone,
}: {
  facts: RowFact[];
  sortField?: string;
  /** The sort field's saved time zone, `due_tz`, when it keeps one. */
  timeZoneField?: string;
  titleField: string;
  useAsDone?: string;
}): SelectType {
  return Object.fromEntries(
    [
      titleField,
      ...facts.map(({ field }) => field.name),
      ...(sortField ? [sortField] : [...STAMPS]),
      ...(timeZoneField ? [timeZoneField] : []),
      ...(useAsDone ? useAsDone.split('.').slice(0, 1) : []),
    ].map((name) => [name, true]),
  );
}

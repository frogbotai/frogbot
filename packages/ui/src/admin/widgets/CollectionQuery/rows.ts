import type { CollectionView } from 'frogbot';
import type { FlattenedField } from 'payload';

const STAMPS = new Set(['createdAt', 'updatedAt']);

/** A field a row shows beside its title: a select as a pill, or a number. */
export type RowFact = { field: FlattenedField; kind: 'number' | 'select' };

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
 * The facts a dashboard row shows beside its title, the way Linear and Asana rows show status and
 * one number: the first select and the first number from the collection's list view (else its
 * first view with columns). A select or number sort field comes first, so a list sorted by amount
 * shows the amount. The title and a date sort field are skipped: the row already shows them.
 */
export function pickRowFacts({
  fields,
  sortField,
  titleField,
  views,
}: {
  fields: FlattenedField[];
  sortField?: string;
  titleField: string;
  views: Pick<CollectionView, 'defaultFields' | 'type'>[];
}): RowFact[] {
  const withFields = views.filter((view) => view.defaultFields?.length);
  const columns =
    (withFields.find((view) => view.type === 'list') ?? withFields[0])?.defaultFields ?? [];

  const dateSort = isDateSort({ fields, sortField });
  const names = [...(sortField && !dateSort ? [sortField] : []), ...columns].filter(
    (name) => name !== titleField && !(dateSort && name === sortField),
  );

  const facts: RowFact[] = [];

  for (const kind of ['select', 'number'] as const) {
    const field = names
      .map((name) => fields.find((candidate) => candidate.name === name))
      .find(
        (candidate) => candidate?.type === kind && !('hasMany' in candidate && candidate.hasMany),
      );

    if (field) facts.push({ field, kind });
  }

  return facts;
}

import { type AnyField, resolveFieldAtPath } from '../../fieldPath.js';

const DUE = new Set(['deadline', 'due', 'end', 'ends']);
const START = new Set(['begin', 'begins', 'start', 'starts']);

function words(path: string): string[] {
  const leaf = path.split('.').at(-1) ?? path;

  return leaf
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z\d]+/);
}

function firstDate(fields: AnyField[], paths: string[], names: Set<string>): string | undefined {
  return paths.find(
    (path) =>
      words(path).some((word) => names.has(word)) &&
      resolveFieldAtPath(fields, path)?.field.type === 'date',
  );
}

/**
 * A board card's due date: the first date field among the card's fields with a whole word `due`,
 * `deadline` or `end` in its name (`dueDate`, `end_at`, not `sendAt`). Its start: the first with
 * `start` or `begin`. A board whose due date has another
 * name uses a custom `Card` with `<DueDate field="…" />`.
 */
export function resolveCardDates(
  fields: AnyField[],
  paths: string[],
): { due?: string; start?: string } {
  const due = firstDate(fields, paths, DUE);

  return { due, start: due ? firstDate(fields, paths, START) : undefined };
}

/**
 * How a card's due date reads: red once it passes, amber today and tomorrow, plain otherwise. A
 * done record's date is always plain (muted by the card). `days` counts from today in the viewer's
 * zone, as `formatRecordDate` returns it; `passed` says a due time today is already behind now.
 */
export function cardDateTone({
  days,
  done,
  passed = false,
}: {
  days: number;
  done: boolean;
  passed?: boolean;
}): 'normal' | 'overdue' | 'soon' {
  if (done) return 'normal';
  if (days < 0 || passed) return 'overdue';
  if (days < 2) return 'soon';

  return 'normal';
}

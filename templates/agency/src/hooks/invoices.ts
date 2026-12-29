import type { FieldHook } from 'frogbot';

type Line = { hours?: unknown; rate?: unknown };

const numberOr0 = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

/** An invoice's reference from its number, such as `INV-0042`. */
export function formatReference(number: number): string {
  return `INV-${String(number).padStart(4, '0')}`;
}

/**
 * Runs on `number` right after FrogBot assigns it, and writes the matching `reference` beside it.
 * Field hooks on one level run side by side, so the reference can't wait for the number in its
 * own hook; the number's hooks run in order.
 */
export const invoiceReference: FieldHook = ({ siblingData, value }) => {
  if (typeof value === 'number') siblingData.reference = formatReference(value);

  return value;
};

/** Hours times rate, added up, then rounded to the cent. */
export const totalOf = (lines: Line[]) =>
  Math.round(
    lines.reduce(
      (sum, line) => sum + numberOr0(line?.hours) * numberOr0(line?.rate),
      0,
    ) * 100,
  ) / 100;

/**
 * An invoice's total: the sum of its lines' hours times rate, rounded to the cent. It is set on
 * every save, so editing a line, or sending lines alone, keeps the total right.
 */
export const invoiceTotal: FieldHook = ({ originalDoc, siblingData }) => {
  const lines: unknown =
    siblingData.lines === undefined ? originalDoc?.lines : siblingData.lines;

  return Array.isArray(lines) ? totalOf(lines) : 0;
};

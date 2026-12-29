import { z } from 'zod';

/** A calendar day as `YYYY-MM-DD` that exists, so `2026-02-31` is refused rather than rolled over. */
export const daySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (day) => {
      const date = new Date(`${day}T00:00:00.000Z`);

      return (
        !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day)
      );
    },
    {
      message: 'That day does not exist.',
    },
  );

/** Hours as a number with at most two decimals, for invoice lines. */
export function hoursOf(seconds: number): number {
  return Math.round((seconds / 3600) * 100) / 100;
}

import { z } from 'zod';

export const rowNumber = z.number().int().positive().max(10_000_000);
export const sheetInput = z.object({
  spreadsheetId: z.string().min(1),
  sheetId: z.number().int().nonnegative(),
});
export const cell = z.json();
export const rowValues = z.union([
  z.array(cell).min(1).max(18278),
  z.record(z.string(), cell).refine((value) => Object.keys(value).length > 0),
]);
export const valueInputOption = z.enum(['RAW', 'USER_ENTERED']).default('USER_ENTERED');
export const readInput = sheetInput.extend({
  headerRow: rowNumber.default(1),
  useHeaderNames: z.boolean().default(false),
});
export const rowOutput = z.object({ row: rowNumber, values: z.record(z.string(), z.string()) });
export const updateOutput = z
  .object({
    spreadsheetId: z.string().nullish(),
    updatedRange: z.string().nullish(),
    updatedRows: z.number().nullish(),
    updatedColumns: z.number().nullish(),
    updatedCells: z.number().nullish(),
  })
  .passthrough();
export const batchOutput = z
  .object({ spreadsheetId: z.string().nullish(), replies: z.array(z.json()).nullish() })
  .passthrough();
export const worksheetOutput = z
  .object({
    sheetId: z.number().int(),
    title: z.string(),
    index: z.number().nullish(),
    gridProperties: z
      .object({ rowCount: z.number().nullish(), columnCount: z.number().nullish() })
      .passthrough()
      .nullish(),
  })
  .passthrough();

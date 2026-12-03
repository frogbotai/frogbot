import { z } from 'zod';

import { defineAction } from '../define.js';
import { previousMonthBoundary, previousMonthInput } from './previousMonth.js';

export const firstDayOfPreviousMonth = defineAction({
  slug: 'firstDayOfPreviousMonth',
  label: 'First Day of Previous Month',
  summary: ({ calls }) =>
    calls.length === 1
      ? 'got the first day of last month'
      : `got the first day of last month ${calls.length} times`,
  description: 'Get the first day of the previous month.',
  input: previousMonthInput,
  output: z.object({ result: z.string() }),
  idempotent: false,
  async run({ input }) {
    return previousMonthBoundary(input, 'startOf');
  },
});

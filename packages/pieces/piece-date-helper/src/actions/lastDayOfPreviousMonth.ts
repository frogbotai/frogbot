import { z } from 'zod';

import { defineAction } from '../define.js';
import { previousMonthBoundary, previousMonthInput } from './previousMonth.js';

export const lastDayOfPreviousMonth = defineAction({
  slug: 'lastDayOfPreviousMonth',
  label: 'Last day of previous month',
  summary: ({ calls }) =>
    calls.length === 1
      ? 'got the last day of last month'
      : `got the last day of last month ${calls.length} times`,
  description: 'Get the last day of the previous month.',
  input: previousMonthInput,
  output: z.object({ result: z.string() }),
  idempotent: false,
  async run({ input }) {
    return previousMonthBoundary(input, 'endOf');
  },
});

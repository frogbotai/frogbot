import { z } from 'zod';

import { defineAction } from '../define.js';

const inputSchema = z.object({
  firstNumber: z.number().meta({ label: 'First Number' }),
  secondNumber: z
    .number()
    .refine((value) => value !== 0, 'Second number cannot be zero')
    .meta({ label: 'Second Number' }),
});

const output = z.number();

export const divideNumbers = defineAction({
  slug: 'divideNumbers',
  label: { en: 'Divide numbers' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `divided ${calls[0].input.firstNumber} by ${calls[0].input.secondNumber}`
      : `divided numbers ${calls.length} times`,
  description: 'Divide the first number by the second number.',
  input: inputSchema,
  output,
  run({ input }) {
    return Promise.resolve(input.firstNumber / input.secondNumber);
  },
});

import { z } from 'zod';

import { defineAction } from '../define.js';

const inputSchema = z.object({
  firstNumber: z.number().meta({ label: 'First Number' }),
  secondNumber: z.number().meta({ label: 'Second Number' }),
});

const output = z.number();

export const getRemainder = defineAction({
  slug: 'getRemainder',
  label: { en: 'Get remainder' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `got the remainder of ${calls[0].input.firstNumber} divided by ${calls[0].input.secondNumber}`
      : `got ${calls.length} remainders`,
  description: 'Get the remainder after dividing the first number by the second number.',
  input: inputSchema,
  output,
  run({ input }) {
    return Promise.resolve(input.firstNumber % input.secondNumber);
  },
});

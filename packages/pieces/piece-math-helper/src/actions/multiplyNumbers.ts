import { z } from 'zod';

import { defineAction } from '../define.js';

const inputSchema = z.object({
  firstNumber: z.number().meta({ label: 'First Number' }),
  secondNumber: z.number().meta({ label: 'Second Number' }),
});

const output = z.number();

export const multiplyNumbers = defineAction({
  slug: 'multiplyNumbers',
  label: { en: 'Multiply numbers' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `multiplied ${calls[0].input.firstNumber} by ${calls[0].input.secondNumber}`
      : `multiplied numbers ${calls.length} times`,
  description: 'Multiply the first number by the second number.',
  input: inputSchema,
  output,
  run({ input }) {
    return Promise.resolve(input.firstNumber * input.secondNumber);
  },
});

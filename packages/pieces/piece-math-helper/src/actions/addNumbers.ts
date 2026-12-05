import { z } from 'zod';

import { defineAction } from '../define.js';

const inputSchema = z.object({
  firstNumber: z.number().meta({ label: 'First Number' }),
  secondNumber: z.number().meta({ label: 'Second Number' }),
});

const output = z.number();

export const addNumbers = defineAction({
  slug: 'addNumbers',
  label: { en: 'Add numbers' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `added ${calls[0].input.firstNumber} and ${calls[0].input.secondNumber}`
      : `added numbers ${calls.length} times`,
  description: 'Add the first number and the second number.',
  input: inputSchema,
  output,
  run({ input }) {
    return Promise.resolve(input.firstNumber + input.secondNumber);
  },
});

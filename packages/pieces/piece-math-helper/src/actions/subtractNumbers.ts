import { z } from 'zod';

import { defineAction } from '../define.js';

const inputSchema = z.object({
  firstNumber: z.number().meta({ label: 'First Number' }),
  secondNumber: z.number().meta({ label: 'Second Number' }),
});

const output = z.number();

export const subtractNumbers = defineAction({
  slug: 'subtractNumbers',
  label: { en: 'Subtract numbers' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `subtracted ${calls[0].input.firstNumber} from ${calls[0].input.secondNumber}`
      : `subtracted numbers ${calls.length} times`,
  description: 'Subtract the first number from the second number.',
  input: inputSchema,
  output,
  run({ input }) {
    return Promise.resolve(input.secondNumber - input.firstNumber);
  },
});

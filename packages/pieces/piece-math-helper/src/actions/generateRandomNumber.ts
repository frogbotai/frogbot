import { z } from 'zod';

import { defineAction } from '../define.js';

const inputSchema = z.object({
  firstNumber: z.number().meta({ label: 'First Number' }),
  secondNumber: z.number().meta({ label: 'Second Number' }),
});

const output = z.number();

export const generateRandomNumber = defineAction({
  slug: 'generateRandomNumber',
  label: { en: 'Generate random number' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `generated a random number between ${calls[0].input.firstNumber} and ${calls[0].input.secondNumber}`
      : `generated ${calls.length} random numbers`,
  description: 'Generate a random integer between two numbers, inclusive.',
  input: inputSchema,
  output,
  run({ input }) {
    return Promise.resolve(
      Math.floor(Math.random() * (input.secondNumber - input.firstNumber + 1) + input.firstNumber),
    );
  },
});

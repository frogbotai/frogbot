import { z } from 'zod';

import { defineAction } from './define.js';

const firstNumber = z.number().meta({ label: 'First Number' });
const twoNumbers = z.object({
  firstNumber,
  secondNumber: z.number().meta({ label: 'Second Number' }),
});

export const addNumbers = defineAction({
  slug: 'addNumbers',
  label: { en: 'Add numbers' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `added ${calls[0].input.firstNumber} and ${calls[0].input.secondNumber}`
      : `added numbers ${calls.length} times`,
  description: 'Add the first number and the second number.',
  input: twoNumbers,
  output: z.number(),
  run({ input }) {
    return Promise.resolve(input.firstNumber + input.secondNumber);
  },
});

export const subtractNumbers = defineAction({
  slug: 'subtractNumbers',
  label: { en: 'Subtract numbers' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `subtracted ${calls[0].input.firstNumber} from ${calls[0].input.secondNumber}`
      : `subtracted numbers ${calls.length} times`,
  description: 'Subtract the first number from the second number.',
  input: twoNumbers,
  output: z.number(),
  run({ input }) {
    return Promise.resolve(input.secondNumber - input.firstNumber);
  },
});

export const multiplyNumbers = defineAction({
  slug: 'multiplyNumbers',
  label: { en: 'Multiply numbers' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `multiplied ${calls[0].input.firstNumber} by ${calls[0].input.secondNumber}`
      : `multiplied numbers ${calls.length} times`,
  description: 'Multiply the first number by the second number.',
  input: twoNumbers,
  output: z.number(),
  run({ input }) {
    return Promise.resolve(input.firstNumber * input.secondNumber);
  },
});

export const divideNumbers = defineAction({
  slug: 'divideNumbers',
  label: { en: 'Divide numbers' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `divided ${calls[0].input.firstNumber} by ${calls[0].input.secondNumber}`
      : `divided numbers ${calls.length} times`,
  description: 'Divide the first number by the second number.',
  input: z.object({
    firstNumber,
    secondNumber: z
      .number()
      .refine((value) => value !== 0, 'Second number cannot be zero')
      .meta({ label: 'Second Number' }),
  }),
  output: z.number(),
  run({ input }) {
    return Promise.resolve(input.firstNumber / input.secondNumber);
  },
});

export const getRemainder = defineAction({
  slug: 'getRemainder',
  label: { en: 'Get remainder' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `got the remainder of ${calls[0].input.firstNumber} divided by ${calls[0].input.secondNumber}`
      : `got ${calls.length} remainders`,
  description: 'Get the remainder after dividing the first number by the second number.',
  input: twoNumbers,
  output: z.number(),
  run({ input }) {
    return Promise.resolve(input.firstNumber % input.secondNumber);
  },
});

export const generateRandomNumber = defineAction({
  slug: 'generateRandomNumber',
  label: { en: 'Generate random number' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `generated a random number between ${calls[0].input.firstNumber} and ${calls[0].input.secondNumber}`
      : `generated ${calls.length} random numbers`,
  description: 'Generate a random integer between two numbers, inclusive.',
  input: twoNumbers,
  output: z.number(),
  run({ input }) {
    return Promise.resolve(
      Math.floor(Math.random() * (input.secondNumber - input.firstNumber + 1) + input.firstNumber),
    );
  },
});

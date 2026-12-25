import { z } from 'zod';

export const objectOutput = z.record(z.string(), z.unknown());
export const listOutput = z.array(objectOutput);
export const successOutput = z.object({ success: z.literal(true), message: z.string() });

export function success(message: string) {
  return { success: true as const, message };
}

export const id = (label: string) => z.string().min(1).meta({ label });
export const handleSource = z.enum([
  'email',
  'phone',
  'twitter',
  'facebook',
  'intercom',
  'front_chat',
  'custom',
]);

import { z } from 'zod';

export const httpOptions = z.object({
  allowPrivateNetwork: z.boolean().default(false),
});

export type HttpOptions = z.output<typeof httpOptions>;

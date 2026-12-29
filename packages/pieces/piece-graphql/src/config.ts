import { z } from 'zod';

export const graphqlOptions = z.object({
  allowPrivateNetwork: z.boolean().default(false),
});

export type GraphqlOptions = z.output<typeof graphqlOptions>;

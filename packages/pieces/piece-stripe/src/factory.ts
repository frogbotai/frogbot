import type { PieceActionDefinition } from 'frogbot/pieces';
import { z } from 'zod';

import type { StripeClient } from './client.js';
import { defineAction } from './define.js';

export const stripeObject = z.record(z.string(), z.json());
export const metadata = z.record(z.string(), z.string()).optional();

type ActionInput = z.ZodObject<Record<string, z.ZodType>>;

type StripeAction<TInput extends ActionInput> = PieceActionDefinition<
  TInput,
  typeof stripeObject,
  Record<string, never>,
  StripeClient
>;

export function action<const TSlug extends string, TInput extends ActionInput>({
  slug,
  label,
  summary,
  description,
  input,
  path,
  method = 'POST',
  idempotent = false,
  map = (value) => value,
  options,
}: {
  slug: TSlug;
  label: StripeAction<TInput>['label'];
  summary: StripeAction<TInput>['summary'];
  description: string;
  input: TInput;
  path: string | ((input: z.output<TInput>) => string);
  method?: 'DELETE' | 'GET' | 'POST' | ((input: z.output<TInput>) => 'DELETE' | 'GET' | 'POST');
  idempotent?: boolean;
  map?: (input: z.output<TInput>) => Record<string, unknown>;
  options?: StripeAction<TInput>['options'];
}) {
  return defineAction({
    slug,
    label,
    summary,
    description,
    input,
    output: stripeObject,
    idempotent,
    options,
    async run({ client, input }) {
      const requestPath = typeof path === 'function' ? path(input) : path;
      const requestMethod = typeof method === 'function' ? method(input) : method;

      return client.request(requestPath, requestMethod, map(input));
    },
  });
}

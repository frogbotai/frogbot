import type { PieceActionDefinition } from 'frogbot/pieces';
import { z } from 'zod';

import type { StripeClient } from './client.js';
import { defineAction } from './define.js';

const output = z.record(z.string(), z.json());
export const metadata = z.record(z.string(), z.string()).optional();
export const optionalAddress = {
  line1: z.string().optional(),
  postalCode: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  country: z.string().optional(),
};

type ActionInput = z.ZodObject<Record<string, z.ZodType>>;

type StripeAction<TInput extends ActionInput> = PieceActionDefinition<
  TInput,
  typeof output,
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
    output,
    idempotent,
    options,
    async run({ client, input }) {
      const requestPath = typeof path === 'function' ? path(input) : path;
      const requestMethod = typeof method === 'function' ? method(input) : method;

      return client.request(requestPath, requestMethod, map(input));
    },
  });
}

export const customerOptions = async ({ client }: { client: StripeClient }) =>
  client.options('customers', (item) => String(item.name || item.email || item.id));

export const productOptions = async ({ client }: { client: StripeClient }) =>
  client.options('products', (item) => String(item.name || item.id));

export const subscriptionOptions = async ({ client }: { client: StripeClient }) =>
  client.options('subscriptions', (item) => String(item.id));

export const invoiceOptions = async ({ client }: { client: StripeClient }) =>
  client.options('invoices', (item) => String(item.number || item.id));

export const payoutOptions = async ({ client }: { client: StripeClient }) =>
  client.options('payouts', (item) => String(item.id));

export const paymentIntentOptions = async ({ client }: { client: StripeClient }) =>
  client.options('payment_intents', (item) => String(item.description || item.id));

export const paymentLinkOptions = async ({ client }: { client: StripeClient }) =>
  client.options('payment_links', (item) => String(item.url || item.id));

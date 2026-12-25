import type { StripeClient } from './client.js';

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

import { sendHttpRequest } from '@frogbotai/piece-http';
import { bare, definePiece, host } from 'frogbot/pieces';
import { z } from 'zod';

import { graphqlOptions } from './config.js';
import { defineAction } from './define.js';

const scalar = z.union([z.string(), z.number(), z.boolean()]);
const endpoint = z.url().refine((value) => {
  const protocol = new URL(value).protocol;

  return protocol === 'http:' || protocol === 'https:';
}, 'URL must use HTTP or HTTPS.');

const graphqlError = z
  .object({
    message: z.string(),
    locations: z.array(z.object({ line: z.number().int(), column: z.number().int() })).optional(),
    path: z.array(z.union([z.string(), z.number().int()])).optional(),
    extensions: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

const graphqlBody = z
  .object({
    data: z.unknown().optional(),
    errors: z.array(graphqlError).optional(),
    extensions: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

const inputSchema = z.object({
  method: z.enum(['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'HEAD']).default('POST'),
  url: endpoint,
  queryParams: z.record(z.string(), z.union([scalar, z.array(scalar)])).default({}),
  headers: z.record(z.string(), z.string()).default({}),
  query: z.string(),
  variables: z.record(z.string(), z.unknown()).optional(),
  timeout: z.number().positive().optional(),
  failsafe: z.boolean().default(false),
});

const output = z.object({
  status: z.number().int(),
  headers: z.record(z.string(), z.string()),
  body: z.union([graphqlBody, z.string(), z.undefined()]),
});

function parseBody(text: string): unknown {
  if (!text) return undefined;

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

async function send(
  input: z.output<typeof inputSchema>,
  allowPrivateNetwork: boolean,
): Promise<z.output<typeof output>> {
  const url = new URL(input.url);

  for (const [name, value] of Object.entries(input.queryParams)) {
    for (const entry of Array.isArray(value) ? value : [value]) {
      url.searchParams.append(name, String(entry));
    }
  }

  const headers = new Headers(input.headers);
  const hasBody = input.method !== 'GET' && input.method !== 'HEAD';

  if (hasBody) {
    if (!headers.has('content-type')) headers.set('content-type', 'application/json');
  } else {
    url.searchParams.set('query', input.query);

    if (input.variables !== undefined) {
      url.searchParams.set('variables', JSON.stringify(input.variables));
    }
  }

  try {
    const response = await sendHttpRequest({
      url,
      followRedirects: false,
      allowPrivateNetwork,
      init: {
        method: input.method,
        headers,
        body: hasBody
          ? JSON.stringify({ query: input.query, variables: input.variables })
          : undefined,
        signal: input.timeout ? AbortSignal.timeout(input.timeout * 1000) : undefined,
      },
    });

    return {
      status: response.status,
      headers: Object.fromEntries(response.headers.entries()),
      body: parseBody(await response.text()) as z.output<typeof output>['body'],
    };
  } catch (error) {
    const { message, cause } = error as Error;
    const reason = (cause instanceof Error && cause.message) || message;

    throw new Error(`GraphQL request failed: ${reason}`, { cause: error });
  }
}

const sendRequest = defineAction({
  slug: 'sendRequest',
  label: 'Send GraphQL request',
  summary: ({ calls }) => {
    if (calls.length > 1) return `sent ${calls.length} GraphQL requests`;

    return bare(
      host(calls[0].input.url),
      (site) => `sent a GraphQL request to ${site}`,
      'sent a GraphQL request',
    );
  },
  description: 'Send a query or mutation to a GraphQL endpoint.',
  input: inputSchema,
  output,
  async run({ input, options }) {
    const response = await send(input, options.allowPrivateNetwork).catch((error: Error) => {
      if (!input.failsafe) throw error;

      return { status: 0, headers: {}, body: { errors: [{ message: error.message }] } };
    });

    const succeeded = response.status >= 200 && response.status < 300;

    if (!succeeded && !input.failsafe) {
      throw new Error(
        `GraphQL request failed with status ${response.status}: ${JSON.stringify(response.body)}`,
      );
    }

    return response;
  },
});

export const createGraphql = definePiece({
  slug: 'graphql',
  label: 'GraphQL',
  icon: 'hierarchy',
  admin: { description: 'Send GraphQL queries and mutations', group: 'Core' },
  options: graphqlOptions,
  actions: [sendRequest],
});

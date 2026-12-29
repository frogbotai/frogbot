import { z } from 'zod';

import { xeroAuth } from './config.js';

const baseUrls = {
  accounting: 'https://api.xero.com/api.xro/2.0/',
  projects: 'https://api.xero.com/projects.xro/2.0/',
  identity: 'https://identity.xero.com/',
  connections: 'https://api.xero.com/',
};

type XeroJSON =
  boolean | null | number | string | XeroJSON[] | { [key: string]: XeroJSON | undefined };

type XeroRequest = {
  path: string;
  tenantId?: string;
  method?: 'DELETE' | 'GET' | 'POST' | 'PUT';
  body?: { [key: string]: XeroJSON | undefined } | Uint8Array<ArrayBuffer>;
  headers?: Record<string, string>;
  query?: Record<string, boolean | number | string | undefined>;
  signal?: AbortSignal;
  base?: keyof typeof baseUrls;
};

export type XeroClient = ReturnType<typeof createXeroClient>;

export function createXeroClient({ auth }: { auth: unknown }) {
  const { accessToken } = xeroAuth.parse(auth);

  async function request<TSchema extends z.ZodType>(input: XeroRequest, schema: TSchema) {
    if (!input.path.startsWith('/') || input.path.startsWith('//')) {
      throw new Error('Xero request paths must be relative.');
    }

    const base = new URL(baseUrls[input.base ?? 'accounting']);
    const url = new URL(input.path.slice(1), base);

    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) {
      throw new Error('Xero request path escapes its API base.');
    }

    Object.entries(input.query ?? {}).forEach(([key, value]) => {
      if (value !== undefined) url.searchParams.set(key, String(value));
    });

    const { body } = input;
    const bytes = body instanceof Uint8Array;
    const response = await fetch(url, {
      method: input.method ?? 'GET',
      headers: {
        ...input.headers,
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
        ...(body && !bytes ? { 'Content-Type': 'application/json' } : {}),
        ...(input.tenantId ? { 'Xero-Tenant-Id': input.tenantId } : {}),
      },
      body: !body || bytes ? body : JSON.stringify(body),
      signal: input.signal,
      redirect: 'error',
    });

    const text = await response.text();

    if (!response.ok) {
      throw new Error(
        `Xero request failed (${response.status}): ${text.slice(0, 500) || response.statusText}`,
      );
    }

    return schema.parse(text ? JSON.parse(text) : null);
  }

  async function listTenants(signal?: AbortSignal) {
    return request(
      { base: 'connections', path: '/connections', signal },
      z.array(z.object({ tenantId: z.string(), tenantName: z.string() })),
    );
  }

  function authorize(headers: Headers) {
    headers.set('authorization', `Bearer ${accessToken}`);
  }

  return { authorize, listTenants, request };
}

export const xeroIdentity = z.object({
  sub: z.string().min(1),
  email: z.string().email(),
  name: z.string().optional(),
});

export const xeroRecord = z.object({}).catchall(z.json());

/** A request whose reply is returned as Xero sends it. */
export const accountingRequest = (client: XeroClient, request: XeroRequest) =>
  client.request(request, xeroRecord);

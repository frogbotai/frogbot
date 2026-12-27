import { vi } from 'vitest';

import type { FrogBotRequest } from '../../../packages/frogbot/src/types/request.js';

export type Call = {
  url: string;
  method: string;
  headers: Headers;
  body?: string;
  form?: FormData;
  raw?: unknown;
  redirect?: RequestRedirect;
  signal?: AbortSignal | null;
};

export type Route = (call: Call) => Response | Promise<Response>;

export const calls: Call[] = [];

export function json(value: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(status === 204 ? null : JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

/** Stubs global `fetch`, records each call, and answers with `route`. */
export function stubFetch(route: Route) {
  calls.length = 0;

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      init?.signal?.throwIfAborted();

      const raw = init?.body;

      const call: Call = {
        url: String(input),
        method: init?.method ?? 'GET',
        headers: new Headers(init?.headers),
        body: typeof raw === 'string' || raw instanceof URLSearchParams ? String(raw) : undefined,
        form: raw instanceof FormData ? raw : undefined,
        raw,
        redirect: init?.redirect,
        signal: init?.signal,
      };

      calls.push(call);

      return route(call);
    }),
  );
}

export function body(call: Call | undefined) {
  return JSON.parse(call?.body ?? 'null');
}

export function path(call: Call | undefined) {
  return new URL(call?.url ?? '').pathname;
}

export function query(call: Call | undefined) {
  return Object.fromEntries(new URL(call?.url ?? '').searchParams);
}

/** A request whose connection resolves to `auth`. */
export function credentialReq(auth: unknown, extra: Record<string, unknown> = {}) {
  return {
    frogbot: {
      connections: {
        resolvePieceCredential: vi.fn().mockResolvedValue({ auth, key: {} }),
      },
    },
    user: null,
    ...extra,
  } as unknown as FrogBotRequest;
}

/** A request whose app has a `files` collection, with `create` and `findByID` spies and stored file bytes. */
export function credentialFilesReq(auth: unknown) {
  const create = vi.fn(({ file }: { file: { name: string } }) =>
    Promise.resolve({ id: `file-${file.name}`, url: `/api/files/file/${file.name}` }),
  );

  const findByID = vi.fn();
  const stored = new Map<string, string>();
  const storageHandler = (_req: unknown, { doc }: { doc: { id: string } }) => {
    const data = stored.get(String(doc.id));

    return data === undefined ? undefined : new Response(data);
  };

  const req = credentialReq(auth, { url: 'https://app.test/api' });

  Object.assign(req.frogbot, {
    config: {
      files: { slug: 'files' },
      _internal: {
        payloadConfig: Promise.resolve({
          serverURL: 'https://app.test',
          collections: [{ slug: 'files', upload: { handlers: [storageHandler] } }],
        }),
      },
    },
    create,
    findByID,
    createRequest: () => Promise.resolve(req),
  });

  return { req, create, findByID, stored };
}

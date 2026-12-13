import { type IncomingMessage, request as httpRequest } from 'node:http';
import { Agent, request as httpsRequest } from 'node:https';
import { Readable } from 'node:stream';

/** Mutual TLS: the CA that signed the smolvm server's certificate, and this app's client certificate and key. */
export type SmolvmTLS = { ca: string | Buffer; cert: string | Buffer; key: string | Buffer };

/**
 * Where a smolvm server is and how to reach it. `headers` go on every request, for a service in front of smolvm
 * that authenticates by header.
 */
export type SmolvmConnection = { url: string; tls?: SmolvmTLS; headers?: Record<string, string> };

/** A smolvm answer that wasn't 2xx. `code` is smolvm's error code, such as `CONFLICT` or `PORT_IN_USE`. */
export class SmolvmError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(`smolvm ${status} ${code}: ${message}`);
    this.name = 'SmolvmError';
    this.status = status;
    this.code = code;
  }
}

export function isSmolvmError(error: unknown, status?: number): error is SmolvmError {
  return error instanceof SmolvmError && (status === undefined || error.status === status);
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function isLoopback(url: string): boolean {
  return LOOPBACK.has(new URL(url).hostname);
}

/**
 * Refuses a URL smolvm itself would refuse to serve: plain HTTP is for loopback only. With `mutualTLS`, as for smolvm
 * itself rather than a service in front of it, `https://` to another host needs `tls` too.
 */
export function checkConnection(
  { tls, url }: SmolvmConnection,
  { mutualTLS = false }: { mutualTLS?: boolean } = {},
): URL {
  const parsed = new URL(url);

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`[vm-smolvm] url must be http:// or https://, got '${url}'`);
  }

  if (parsed.protocol === 'http:' && !LOOPBACK.has(parsed.hostname)) {
    throw new Error(
      `[vm-smolvm] '${url}' is plain HTTP to another host. smolvm serves other hosts only over mutual TLS: use https:// with \`tls: { ca, cert, key }\`.`,
    );
  }

  if (mutualTLS && !tls && !LOOPBACK.has(parsed.hostname)) {
    throw new Error(
      `[vm-smolvm] '${url}' needs mutual TLS: smolvm serves other hosts only with \`tls: { ca, cert, key }\`.`,
    );
  }

  return parsed;
}

export type SmolvmRequest = {
  method: 'DELETE' | 'GET' | 'PATCH' | 'POST' | 'PUT';
  path: string;
  query?: Record<string, number | string | undefined>;
  json?: unknown;
  body?: Uint8Array;
  signal?: AbortSignal;
};

/** Sends requests to one smolvm server's `/api/v1`. */
export type SmolvmHttp = {
  url: string;
  /** Answers the JSON body, or `undefined` for an empty one. Throws `SmolvmError` on a non-2xx answer. */
  json: <T>(request: SmolvmRequest) => Promise<T>;
  /** Answers the body as a stream. Throws `SmolvmError` on a non-2xx answer. */
  stream: (request: SmolvmRequest) => Promise<{ type: string; body: Readable }>;
};

async function bytesOf(stream: Readable): Promise<Buffer> {
  const parts: Buffer[] = [];

  for await (const part of stream) parts.push(part as Buffer);

  return Buffer.concat(parts);
}

async function errorOf(response: IncomingMessage): Promise<SmolvmError> {
  const text = (await bytesOf(response)).toString('utf8');
  const status = response.statusCode ?? 0;

  try {
    const parsed = JSON.parse(text) as { code?: string; error?: string };

    return new SmolvmError(status, parsed.code ?? 'UNKNOWN', parsed.error ?? text);
  } catch {
    return new SmolvmError(status, 'UNKNOWN', text);
  }
}

export function smolvmHttp(connection: SmolvmConnection): SmolvmHttp {
  const base = checkConnection(connection);
  const secure = base.protocol === 'https:';
  const agent =
    secure && connection.tls ? new Agent({ ...connection.tls, keepAlive: true }) : undefined;

  function send(request: SmolvmRequest): Promise<IncomingMessage> {
    const target = new URL(`${base.pathname.replace(/\/$/, '')}/api/v1${request.path}`, base);

    for (const [key, value] of Object.entries(request.query ?? {})) {
      if (value !== undefined) target.searchParams.set(key, String(value));
    }

    const body =
      request.json === undefined ? request.body : Buffer.from(JSON.stringify(request.json));

    return new Promise((resolve, reject) => {
      const outgoing = (secure ? httpsRequest : httpRequest)(target, {
        method: request.method,
        ...(agent ? { agent } : {}),
        ...(request.signal ? { signal: request.signal } : {}),
        headers: {
          ...connection.headers,
          accept: 'application/json',
          ...(request.json === undefined ? {} : { 'content-type': 'application/json' }),
          ...(body ? { 'content-length': body.byteLength } : {}),
        },
      });

      outgoing.once('response', resolve);
      outgoing.once('error', reject);
      outgoing.end(body);
    });
  }

  return {
    url: connection.url,
    async json<T>(request: SmolvmRequest): Promise<T> {
      const response = await send(request);

      if ((response.statusCode ?? 0) >= 300) throw await errorOf(response);

      const text = (await bytesOf(response)).toString('utf8');

      return (text ? JSON.parse(text) : undefined) as T;
    },
    async stream(request) {
      const response = await send(request);

      if ((response.statusCode ?? 0) >= 300) throw await errorOf(response);

      return { type: String(response.headers['content-type'] ?? ''), body: response };
    },
  };
}

export function toWebStream(body: Readable): ReadableStream<Uint8Array> {
  return Readable.toWeb(body) as ReadableStream<Uint8Array>;
}

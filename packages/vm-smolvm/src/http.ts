import { type IncomingMessage, request as httpRequest } from 'node:http';
import { Agent, request as httpsRequest } from 'node:https';
import { Readable } from 'node:stream';

import { frogbotError } from 'frogbot';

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

function parseURL(url: string): URL {
  if (!URL.canParse(url)) throw new Error('[vm-smolvm] `url` is not a valid URL.');

  return new URL(url);
}

function withoutPassword(url: URL): string {
  if (!url.username && !url.password) return url.href.replace(/\/$/, '');

  const bare = new URL(url);

  bare.username = '';
  bare.password = '';

  return bare.href.replace(/\/$/, '');
}

function basicAuth({ password, username }: URL): Record<string, string> {
  if (!username && !password) return {};

  const pair = `${decodeURIComponent(username)}:${decodeURIComponent(password)}`;

  return { authorization: `Basic ${Buffer.from(pair).toString('base64')}` };
}

/**
 * Refuses a URL smolvm itself would refuse to serve: plain HTTP is for loopback only. With `mutualTLS`, as for smolvm
 * itself rather than a service in front of it, `https://` to another host needs `tls` too, unless the URL has a password.
 */
export function checkConnection(
  { tls, url }: SmolvmConnection,
  { mutualTLS = false }: { mutualTLS?: boolean } = {},
): URL {
  const parsed = parseURL(url);
  const shown = withoutPassword(parsed);

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`[vm-smolvm] url must be http:// or https://, got '${shown}'`);
  }

  if (parsed.protocol === 'http:' && !LOOPBACK.has(parsed.hostname)) {
    throw new Error(
      `[vm-smolvm] '${shown}' is plain HTTP to another host. smolvm serves other hosts only over mutual TLS: use https:// with \`tls: { ca, cert, key }\`.`,
    );
  }

  if (mutualTLS && !tls && !parsed.password && !LOOPBACK.has(parsed.hostname)) {
    throw new Error(
      `[vm-smolvm] '${shown}' needs mutual TLS: smolvm serves other hosts only with \`tls: { ca, cert, key }\`. A proxy in front of it can take a user name and password in the URL instead.`,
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
  /** The server answers this at once, so one that hasn't after `ANSWER_MS` can't be reached. */
  quick?: boolean;
};

const ANSWER_MS = 10_000;

/** Sends requests to one smolvm server's `/api/v1`. */
export type SmolvmHttp = {
  /** The server, without the user name and password its URL came with. */
  url: string;
  /**
   * Answers the JSON body, or `undefined` for an empty one. Throws `SmolvmError` on a non-2xx answer, and
   * `vm.unreachable` when the server doesn't answer, or a proxy answers for it.
   */
  json: <T>(request: SmolvmRequest) => Promise<T>;
  /** Answers the body as a stream. Throws as `json` does. */
  stream: (request: SmolvmRequest) => Promise<{ type: string; body: Readable }>;
};

async function bytesOf(stream: Readable): Promise<Buffer> {
  const parts: Buffer[] = [];

  for await (const part of stream) parts.push(part as Buffer);

  return Buffer.concat(parts);
}

function answerOf(text: string): { code?: unknown; error?: unknown } {
  try {
    return (JSON.parse(text) ?? {}) as { code?: unknown; error?: unknown };
  } catch {
    return {};
  }
}

function failure(cause: unknown, { signal }: SmolvmRequest): Error {
  return signal?.aborted && cause instanceof Error
    ? cause
    : frogbotError('vm.unreachable', { cause });
}

function errorOf(status: number, text: string): Error {
  const { code, error } = answerOf(text);
  const known = typeof code === 'string' && typeof error === 'string';

  if (known && (status !== 404 || code === 'NOT_FOUND')) {
    return new SmolvmError(status, code, error);
  }

  const cause = new SmolvmError(status, 'UNKNOWN', text);

  return status === 404 || status >= 500 ? frogbotError('vm.unreachable', { cause }) : cause;
}

export function smolvmHttp(connection: SmolvmConnection): SmolvmHttp {
  const parsed = checkConnection(connection);
  const url = withoutPassword(parsed);
  const base = new URL(url);
  const headers = { ...basicAuth(parsed), ...connection.headers };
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
          ...headers,
          accept: 'application/json',
          ...(request.json === undefined ? {} : { 'content-type': 'application/json' }),
          ...(body ? { 'content-length': body.byteLength } : {}),
        },
      });

      let answer: IncomingMessage | undefined;

      const late = setTimeout(
        () => (answer ?? outgoing).destroy(new Error(`No answer in ${ANSWER_MS / 1_000} seconds.`)),
        ANSWER_MS,
      );

      const inTime = () => clearTimeout(late);

      if (!request.quick) {
        outgoing.once('socket', (socket) => {
          if (socket.connecting) socket.once(secure ? 'secureConnect' : 'connect', inTime);
          else inTime();
        });
      }

      outgoing.once('close', inTime);

      outgoing.once('response', (response) => {
        answer = response;
        resolve(response);
      });

      outgoing.once('error', (cause) => reject(failure(cause, request)));

      outgoing.end(body);
    });
  }

  async function textOf(response: IncomingMessage, request: SmolvmRequest): Promise<string> {
    try {
      return (await bytesOf(response)).toString('utf8');
    } catch (cause) {
      throw failure(cause, request);
    }
  }

  return {
    url,
    async json<T>(request: SmolvmRequest): Promise<T> {
      const response = await send(request);
      const text = await textOf(response, request);
      const status = response.statusCode ?? 0;

      if (status >= 300) throw errorOf(status, text);

      try {
        return (text ? JSON.parse(text) : undefined) as T;
      } catch (cause) {
        throw failure(cause, request);
      }
    },
    async stream(request) {
      const response = await send(request);
      const status = response.statusCode ?? 0;

      if (status >= 300) throw errorOf(status, await textOf(response, request));

      return { type: String(response.headers['content-type'] ?? ''), body: response };
    },
  };
}

export function toWebStream(body: Readable): ReadableStream<Uint8Array> {
  return Readable.toWeb(body) as ReadableStream<Uint8Array>;
}

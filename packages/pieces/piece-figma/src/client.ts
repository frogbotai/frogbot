import type { FrogBotRequest } from 'frogbot';
import { z } from 'zod';

export const FIGMA_API = 'https://api.figma.com';
export const FIGMA_DOCS = 'https://docs.frogbot.ai/pieces/figma';

/** A Figma access token: a personal access token by default, or a sign-in's OAuth token. */
export const figmaAuth = z.object({
  accessToken: z.string().min(1).meta({ secret: true }),
  refreshToken: z.string().min(1).optional().meta({ secret: true }),
  /** `oauth` sends the token as `Authorization: Bearer`; a personal token goes in `X-Figma-Token`. */
  tokenType: z.enum(['personal', 'oauth']).optional(),
});

export type FigmaAuth = z.output<typeof figmaAuth>;

/** Figma's rate-limit tier for an endpoint. Tier 1 is the tightest. */
export type FigmaTier = 1 | 2;

export type FigmaErrorReason =
  | 'bad-request'
  | 'no-access'
  | 'not-found'
  | 'render-failed'
  | 'rate-limited'
  | 'seat-limit'
  | 'download-failed'
  | 'failed';

const anchors: Record<FigmaErrorReason, string> = {
  'bad-request': 'bad-request',
  'no-access': 'no-access',
  'not-found': 'not-found',
  'render-failed': 'render-failed',
  'rate-limited': 'rate-limited',
  'seat-limit': 'monthly-limit',
  'download-failed': 'download-failed',
  failed: 'errors',
};

/** The docs heading that says how to fix an error. */
export function figmaDocsLink(reason: FigmaErrorReason): string {
  return `${FIGMA_DOCS}#${anchors[reason]}`;
}

/** A Figma failure, with what to do and the docs heading that explains it. */
export class FigmaError extends Error {
  readonly reason: FigmaErrorReason;
  readonly status?: number;

  constructor({
    reason,
    message,
    status,
  }: {
    reason: FigmaErrorReason;
    message: string;
    status?: number;
  }) {
    super(`${message} See ${figmaDocsLink(reason)}`);
    this.name = 'FigmaError';
    this.reason = reason;
    this.status = status;
  }
}

function vendorMessage(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') {
    return typeof body === 'string' && body.trim() ? body.trim().slice(0, 300) : undefined;
  }

  const record = body as Record<string, unknown>;
  const message = [record.err, record.message, record.reason].find(
    (value): value is string => typeof value === 'string' && value.trim() !== '',
  );

  return message?.trim().slice(0, 300);
}

function waitText(seconds: number): string {
  if (seconds < 120) return `${Math.ceil(seconds)} seconds`;
  if (seconds < 7200) return `${Math.ceil(seconds / 60)} minutes`;
  if (seconds < 172800) return `${Math.ceil(seconds / 3600)} hours`;

  return `${Math.ceil(seconds / 86400)} days`;
}

const DAY = 86_400;

function rateLimitError(headers: Headers, tier: FigmaTier): FigmaError {
  const retryAfter = Number(headers.get('retry-after'));
  const planTier = headers.get('x-figma-plan-tier');
  const limitType = headers.get('x-figma-rate-limit-type');
  const upgrade = headers.get('x-figma-upgrade-link');
  const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined;
  const plan = [planTier && `plan tier ${planTier}`, limitType && `limit type ${limitType}`]
    .filter(Boolean)
    .join(', ');

  const monthly = wait !== undefined && (wait >= DAY || (limitType === 'low' && wait >= 3600));

  if (monthly) {
    return new FigmaError({
      reason: 'seat-limit',
      status: 429,
      message: `Figma's monthly limit for this account is used up${plan ? ` (${plan})` : ''}. Reading files often needs a Full or Dev seat${upgrade ? `: ${upgrade}` : ''}. Otherwise retry in ${waitText(wait)}.`,
    });
  }

  return new FigmaError({
    reason: 'rate-limited',
    status: 429,
    message: `Figma rate-limited the call${plan ? ` (${plan})` : ''}. Retry in ${wait === undefined ? 'about a minute' : waitText(wait)}. This is a Tier ${tier} endpoint.${upgrade ? ` A Full or Dev seat has higher limits: ${upgrade}` : ''}`,
  });
}

function responseError(response: Response, body: unknown, tier: FigmaTier): FigmaError {
  const { status } = response;
  const vendor = vendorMessage(body);
  const detail = vendor ? `: ${vendor}` : '';

  if (status === 429) return rateLimitError(response.headers, tier);

  if (status === 400) {
    return new FigmaError({
      reason: 'bad-request',
      status,
      message: `Figma refused the request (400)${detail}. Fix the parameter it names.`,
    });
  }

  if (status === 401 || status === 403) {
    return new FigmaError({
      reason: 'no-access',
      status,
      message: `Figma refused access (${status})${detail}. The connected account can't open this file, or its token lacks file_content:read: share the file with it or reconnect Figma.`,
    });
  }

  if (status === 404) {
    return new FigmaError({
      reason: 'not-found',
      status,
      message: `Figma found no such file (404)${detail}. Check the link or file key.`,
    });
  }

  if (status >= 500) {
    return new FigmaError({
      reason: 'render-failed',
      status,
      message: `Figma failed (${status})${detail}. Rendering a large or complex node can fail: try a smaller node or a lower scale.`,
    });
  }

  return new FigmaError({
    reason: 'failed',
    status,
    message: `Figma request failed (${status})${detail}.`,
  });
}

type Query = Record<string, string | number | boolean | undefined>;

/** Download limits: how many files one call saves, and how large each may be. */
export const downloadLimits = { files: 10, bytes: 50 * 1024 * 1024, timeoutMs: 120_000 };

export class FigmaClient {
  readonly accessToken: string;
  readonly tokenType: 'personal' | 'oauth';

  constructor(auth: FigmaAuth) {
    this.accessToken = auth.accessToken;
    this.tokenType = auth.tokenType ?? 'personal';
  }

  authorize(headers: Headers): void {
    if (this.tokenType === 'oauth') headers.set('authorization', `Bearer ${this.accessToken}`);
    else headers.set('x-figma-token', this.accessToken);
  }

  /** GETs a Figma REST path and parses its JSON body with `schema`. */
  async get<T>({
    path,
    query = {},
    schema,
    tier = 1,
    signal,
  }: {
    path: string;
    query?: Query;
    schema: z.ZodType<T>;
    tier?: FigmaTier;
    signal?: AbortSignal;
  }): Promise<T> {
    const url = new URL(path, FIGMA_API);

    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }

    const headers = new Headers({ accept: 'application/json' });
    this.authorize(headers);

    const timeout = AbortSignal.timeout(60_000);
    const response = await fetch(url, {
      headers,
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });

    const text = await response.text();
    let body: unknown = text;

    try {
      body = text ? JSON.parse(text) : undefined;
    } catch {
      body = text;
    }

    if (!response.ok) throw responseError(response, body, tier);

    return schema.parse(body);
  }

  /**
   * Downloads a rendered or original image from the link Figma returned: https only, no redirects,
   * no credentials, at most `downloadLimits.bytes`.
   */
  async download(
    link: string,
    signal?: AbortSignal,
  ): Promise<{ data: Buffer; contentType?: string }> {
    let url: URL;

    try {
      url = new URL(link);
    } catch {
      throw new FigmaError({
        reason: 'download-failed',
        message: 'Figma returned an image link that is not a URL.',
      });
    }

    if (url.protocol !== 'https:' || url.username || url.password) {
      throw new FigmaError({
        reason: 'download-failed',
        message: 'Figma returned an image link that is not plain https, so it was not downloaded.',
      });
    }

    const timeout = AbortSignal.timeout(downloadLimits.timeoutMs);
    let response: Response;

    try {
      response = await fetch(url, {
        redirect: 'error',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
    } catch (cause) {
      signal?.throwIfAborted();
      throw new FigmaError({
        reason: 'download-failed',
        message: `Downloading an image from Figma failed: ${cause instanceof Error ? cause.message : String(cause)}.`,
      });
    }

    if (!response.ok || !response.body) {
      throw new FigmaError({
        reason: 'download-failed',
        status: response.status,
        message: `Downloading an image from Figma failed (${response.status}).`,
      });
    }

    const declared = Number(response.headers.get('content-length'));

    if (Number.isFinite(declared) && declared > downloadLimits.bytes) {
      await response.body.cancel();
      throw tooLarge();
    }

    const chunks: Uint8Array[] = [];
    let size = 0;

    try {
      for await (const chunk of response.body) {
        size += chunk.byteLength;

        if (size > downloadLimits.bytes) throw tooLarge();

        chunks.push(chunk);
      }
    } catch (cause) {
      signal?.throwIfAborted();
      if (cause instanceof FigmaError) throw cause;
      throw new FigmaError({
        reason: 'download-failed',
        message: `Downloading an image from Figma stopped partway: ${cause instanceof Error ? cause.message : String(cause)}.`,
      });
    }

    return {
      data: Buffer.concat(chunks),
      contentType: response.headers.get('content-type')?.split(';')[0]?.trim() || undefined,
    };
  }
}

function tooLarge(): FigmaError {
  return new FigmaError({
    reason: 'download-failed',
    message: `An image from Figma is larger than ${downloadLimits.bytes / 1024 / 1024} MB. Export a smaller node or a lower scale.`,
  });
}

export function createFigmaClient({ auth }: { auth: unknown }): FigmaClient {
  return new FigmaClient(figmaAuth.parse(auth));
}

export function requestSignal(req: FrogBotRequest): AbortSignal | undefined {
  req.signal?.throwIfAborted();

  return req.signal ?? undefined;
}

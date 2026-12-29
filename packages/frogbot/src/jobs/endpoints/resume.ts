import { htmlPage, LOAD_NOTHING_POLICY } from '../../endpoints/htmlPage.js';
import type { Endpoint } from '../../endpoints/types.js';
import { frogbotError, type FrogBotErrorCode } from '../../errors/catalog.js';
import { withHeaders } from '../../errors/FrogBotError.js';
import { isFrogBotError } from '../../errors/isFrogBotError.js';
import { toPayloadRequest } from '../../seams/request.js';
import type { FrogBotRequest } from '../../types/request.js';
import { findWaitpoint, resumeWaitpoint } from '../waitpoints/operations.js';
import type { Waitpoint } from '../waitpoints/types.js';

const css = `body { font-family: system-ui, sans-serif; margin: 0; padding: 2rem; }
main { max-width: 32rem; margin: 4rem auto; }
button { font: inherit; padding: 0.75rem 1.25rem; cursor: pointer; }`;

const headers = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': LOAD_NOTHING_POLICY,
};

const failures = {
  'request.invalid': { title: 'Invalid response', message: 'The response body is invalid.' },
  'job.waitpoint-not-found': {
    title: 'Link not found',
    message: 'This resume link is not available.',
  },
  'job.waitpoint-consumed': {
    title: 'Link already used',
    message: 'This resume link has already been used.',
  },
  'job.waitpoint-expired': { title: 'Link expired', message: 'This resume link has expired.' },
  internal: {
    title: 'Unable to process response',
    message: 'FrogBot could not process this request. Please try again later.',
  },
} satisfies Partial<Record<FrogBotErrorCode, { title: string; message: string }>>;

type FailureCode = keyof typeof failures;

function page({
  title,
  message,
  status = 200,
  confirm = false,
  head = false,
}: {
  title: string;
  message: string;
  status?: number;
  confirm?: boolean;
  head?: boolean;
}): Response {
  const { html, csp } = htmlPage({
    title: `${title} · FrogBot`,
    body: `<p>FrogBot</p><h1>${title}</h1><p>${message}</p>${confirm ? '<form method="post"><button type="submit">Resume workflow</button></form>' : ''}`,
    css,
    look: 'auto',
    meta: '<meta name="referrer" content="no-referrer">',
  });

  return new Response(head ? null : html, {
    status,
    headers: {
      ...headers,
      'Content-Security-Policy': `${csp}; form-action 'self'`,
      'Content-Type': 'text/html; charset=utf-8',
    },
  });
}

function errorPage(code: FailureCode, head = false): Response {
  return page({ ...failures[code], status: frogbotError.definitions[code].status, head });
}

function logFailure(req: FrogBotRequest, error: unknown): void {
  req.frogbot.logger.error({ err: error, msg: 'FrogBot resume link failed.' });
}

function unavailable(waitpoint: Waitpoint | undefined): FailureCode | undefined {
  if (waitpoint?.kind !== 'resumable') return 'job.waitpoint-not-found';

  if (waitpoint.status === 'resumed') return 'job.waitpoint-consumed';

  if (waitpoint.status === 'expired') return 'job.waitpoint-expired';

  const expiresAt = Date.parse(waitpoint.expiresAt ?? '');

  if (Number.isNaN(expiresAt)) throw new Error(`Waitpoint ${waitpoint.id} has no readable expiry.`);

  return expiresAt <= Date.now() ? 'job.waitpoint-expired' : undefined;
}

async function confirmation(req: FrogBotRequest): Promise<Response> {
  const head = req.method?.toUpperCase() === 'HEAD';
  const token = req.routeParams?.token;

  if (typeof token !== 'string' || !token) return errorPage('job.waitpoint-not-found', head);

  try {
    const code = unavailable(await findWaitpoint({ req: toPayloadRequest(req), token }));

    if (code) return errorPage(code, head);

    return page({
      title: 'Resume workflow',
      message: 'Confirm to continue this workflow. Opening this link does not resume it.',
      confirm: true,
      head,
    });
  } catch (error) {
    logFailure(req, error);

    return errorPage('internal', head);
  }
}

async function readData(req: FrogBotRequest, form: boolean): Promise<unknown> {
  const body = await req.text!();

  if (form) {
    if (new URLSearchParams(body).size) {
      throw frogbotError('request.invalid', 'The confirmation form takes no fields.');
    }

    return {};
  }

  try {
    return JSON.parse(body);
  } catch {
    throw frogbotError('request.invalid-json');
  }
}

async function resume(req: FrogBotRequest): Promise<Response> {
  const contentType = req.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  const form = contentType === 'application/x-www-form-urlencoded';

  try {
    const token = req.routeParams?.token;

    if (typeof token !== 'string' || !token) throw frogbotError('job.waitpoint-not-found');

    if (!form && contentType !== 'application/json') {
      throw frogbotError('request.unsupported-media-type');
    }

    const data = await readData(req, form);

    await resumeWaitpoint({ req: toPayloadRequest(req), token, data });
  } catch (error) {
    const known = isFrogBotError(error);

    if (!form) {
      throw known
        ? withHeaders(error, headers)
        : frogbotError('internal', { headers, cause: error });
    }

    if (!known) logFailure(req, error);

    return errorPage(
      known && Object.hasOwn(failures, error.code) ? (error.code as FailureCode) : 'internal',
    );
  }

  if (!form) return Response.json({ ok: true }, { headers });

  return page({
    title: 'Response recorded',
    message: 'Your response has been recorded. You can close this page now.',
  });
}

export function buildResumeEndpoints(): Endpoint[] {
  return [
    { path: '/jobs/:token/resume', method: 'get', handler: confirmation },
    { path: '/jobs/:token/resume', method: 'head', handler: confirmation },
    { path: '/jobs/:token/resume', method: 'post', handler: resume },
  ];
}

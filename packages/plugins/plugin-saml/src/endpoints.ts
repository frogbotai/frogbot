import { completeSignIn, type Endpoint, type FrogBotRequest } from 'frogbot';
import { signInFailureResponse } from 'frogbot/internal';

import { precheckResponse } from './assertion.js';
import { samlError } from './errors.js';
import {
  consumeFinish,
  consumeFlow,
  createFinish,
  createFlow,
  kvCacheProvider,
  type SamlURLs,
  samlURLs,
} from './flow.js';
import type { SamlPluginOptions } from './options.js';
import { serviceProvider, verifyResponse } from './sp.js';
import { assertSubjectFree, pinSubject } from './subject.js';

/** The largest ACS body read, in bytes. */
export const MAX_BODY = 256 * 1024;

const noStore = () =>
  new Headers({ 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });

const redirect = (location: string, headers: Headers) => {
  headers.set('location', location);

  return new Response(null, { status: 303, headers });
};

/** `value` as a path on `origin`; throws `saml.flow` for anything else. */
export function safeReturnTo(value: string, origin: string): string {
  const url = URL.parse(value, origin);
  if (
    !url ||
    !value ||
    value !== value.trim() ||
    /[\\\p{Cc}]/u.test(value) ||
    url.origin !== origin ||
    url.pathname.startsWith('//') ||
    url.username ||
    url.password
  ) {
    throw samlError('saml.flow');
  }

  return `${url.pathname}${url.search}${url.hash}`;
}

/** The body as text, refusing more than `MAX_BODY` bytes before reading or while streaming. */
export async function readCappedBody(req: FrogBotRequest): Promise<string> {
  const length = Number(req.headers.get('content-length') ?? 0);
  if (length > MAX_BODY) throw samlError('saml.body-too-large');

  const body = req.body;
  if (!body) return '';

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;

    size += value.byteLength;
    if (size > MAX_BODY) {
      await reader.cancel();
      throw samlError('saml.body-too-large');
    }

    chunks.push(value);
  }

  return Buffer.concat(chunks).toString('utf8');
}

const formType = (req: FrogBotRequest) =>
  (req.headers.get('content-type') ?? '').split(';', 1)[0].trim().toLowerCase() ===
  'application/x-www-form-urlencoded';

function decodeResponse(value: string): string {
  const compact = value.replace(/\s+/g, '');
  if (!compact || !/^[A-Za-z0-9+/]+={0,2}$/.test(compact) || compact.length % 4 !== 0) {
    throw samlError('saml.response');
  }

  return Buffer.from(compact, 'base64').toString('utf8');
}

function defaultReturnTo(urls: SamlURLs): string {
  return urls.isAdminCollection ? urls.adminRoute : '/';
}

/** The start, ACS, finish and metadata endpoints of one SAML instance. */
export function samlEndpoints(
  options: SamlPluginOptions,
  { errorURL }: { errorURL?: string } = {},
): Endpoint[] {
  const { collection, slug } = options;
  const failure = ({
    req,
    error,
    headers,
  }: {
    req: FrogBotRequest;
    error: unknown;
    headers: Headers;
  }) => signInFailureResponse({ req, error, headers, collectionSlug: collection, errorURL });

  const path = `/saml/${slug}`;
  const urlsFor = (req: FrogBotRequest) => samlURLs(req, collection, slug);
  const cacheFor = (req: FrogBotRequest) =>
    kvCacheProvider(req.frogbot.kv, `${collection}:${slug}`);

  return [
    {
      method: 'get',
      path,
      handler: async (req) => {
        const headers = noStore();
        const urls = urlsFor(req);

        try {
          const params = new URL(req.url!).searchParams;
          if (params.getAll('returnTo').length > 1) throw samlError('saml.flow');

          const returnTo = safeReturnTo(
            params.get('returnTo') ?? defaultReturnTo(urls),
            urls.origin,
          );

          const { flow, setCookie } = await createFlow({ req, urls, collection, slug, returnTo });
          const location = await serviceProvider({
            cacheProvider: cacheFor(req),
            urls,
            options,
            requestId: flow.requestId,
          }).getAuthorizeUrlAsync(flow.state, undefined, {});

          headers.append('set-cookie', setCookie);

          return redirect(location, headers);
        } catch (error) {
          return failure({ req, error, headers });
        }
      },
    },
    {
      method: 'post',
      path: `${path}/acs`,
      handler: async (req) => {
        const headers = noStore();
        const urls = urlsFor(req);

        try {
          if (!formType(req)) throw samlError('saml.media-type');

          const form = new URLSearchParams(await readCappedBody(req));
          const responses = form.getAll('SAMLResponse');
          const relayStates = form.getAll('RelayState');
          if (responses.length !== 1 || relayStates.length > 1) throw samlError('saml.response');

          const xml = decodeResponse(responses[0]);
          const { inResponseTo } = precheckResponse(xml, urls.acs);
          if (!inResponseTo) return redirect(urls.start, headers);

          const flow = await consumeFlow({ req, state: relayStates[0], collection, slug });
          if (flow.requestId !== inResponseTo) throw samlError('saml.flow');

          const identity = await verifyResponse({
            saml: serviceProvider({ cacheProvider: cacheFor(req), urls, options }),
            samlResponse: responses[0],
            urls,
            options,
            requestId: flow.requestId,
          });

          const id = await createFinish(req, {
            state: flow.state,
            browser: flow.browser,
            returnTo: flow.returnTo,
            collection,
            slug,
            ...identity,
          });

          return redirect(`${urls.finish}?id=${id}`, headers);
        } catch (error) {
          return failure({ req, error, headers });
        }
      },
    },
    {
      method: 'get',
      path: `${path}/finish`,
      handler: async (req) => {
        const headers = noStore();
        const urls = urlsFor(req);

        try {
          const params = new URL(req.url!).searchParams;
          if (params.getAll('id').length !== 1) throw samlError('saml.flow');

          const finish = await consumeFinish({
            req,
            urls,
            id: params.get('id'),
            collection,
            slug,
            headers,
          });

          const email = finish.email.trim().toLowerCase();
          const subject = finish.subject;
          if (options.subject && !subject) throw samlError('saml.subject');
          if (subject) {
            await assertSubjectFree({ req, collection, provider: slug, subject, email });
          }

          return await completeSignIn({
            req,
            collectionSlug: collection,
            method: slug,
            email,
            returnTo: finish.returnTo,
            headers,
            ...(subject && {
              verifyUser: ({ user }) =>
                pinSubject({ req, collection, provider: slug, subject, user }),
            }),
          });
        } catch (error) {
          return failure({ req, error, headers });
        }
      },
    },
    {
      method: 'get',
      path: `${path}/metadata`,
      handler: (req) => {
        const urls = urlsFor(req);
        const xml = serviceProvider({
          cacheProvider: cacheFor(req),
          urls,
          options,
        }).generateServiceProviderMetadata(null, null);

        return new Response(xml, {
          headers: { 'content-type': 'application/samlmetadata+xml; charset=utf-8' },
        });
      },
    },
  ];
}

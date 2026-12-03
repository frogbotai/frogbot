import type { CollectionBeforeSignInHook } from '../../collections/config/types.js';
import {
  consumeOAuthState,
  createOAuthState,
  exchangeOAuthCode,
  lookupOAuthAccount,
} from '../../connections/oauth/index.js';
import type { Endpoint } from '../../endpoints/types.js';
import { frogbotError } from '../../errors/catalog.js';
import type { SignInMethod } from '../../pieces/types.js';
import type { FrogBotRequest } from '../../types/request.js';
import { signInFailureResponse } from './failure.js';
import { finishSignIn } from './finish.js';
import { resolveSignInIdentity } from './identity.js';

async function routeURLs({
  req,
  collectionSlug,
  method,
}: {
  req: FrogBotRequest;
  collectionSlug: string;
  method: SignInMethod;
}) {
  const config = await req.frogbot.config._internal.payloadConfig;
  const server = new URL(config.serverURL || new URL(req.url!).origin);
  if (
    !['http:', 'https:'].includes(server.protocol) ||
    server.username ||
    server.password ||
    server.search ||
    server.hash
  ) {
    throw frogbotError('oauth.configuration');
  }

  const prefix = config.routes.api.replace(/\/+$/, '');
  if (
    (prefix && !prefix.startsWith('/')) ||
    prefix.startsWith('//') ||
    /[\\\p{Cc}?#]/u.test(prefix)
  ) {
    throw frogbotError('oauth.configuration');
  }

  return {
    callbackUrl: new URL(
      `${prefix}/${encodeURIComponent(collectionSlug)}/sign-in/${encodeURIComponent(method.slug)}/callback`,
      server.origin,
    ).href,
    returnTo: collectionSlug === config.admin.user ? config.routes.admin : '/',
    cookiePrefix: config.cookiePrefix,
  };
}

const unknownMethod = () => frogbotError('route.not-found', 'No sign-in method at this path.');

export function buildSignInEndpoints({
  collectionSlug,
  methods,
  beforeSignIn = [],
  errorURL,
}: {
  collectionSlug: string;
  methods: SignInMethod[];
  beforeSignIn?: CollectionBeforeSignInHook[];
  errorURL?: string;
}): Endpoint[] {
  if (!methods.length) return [];
  const methodFor = (req: FrogBotRequest) =>
    methods.find(({ slug }) => slug === req.routeParams?.piece);

  const failure = (
    req: FrogBotRequest,
    error: unknown,
    headers: Headers,
    { denied, errorTo }: { denied?: boolean; errorTo?: string } = {},
  ) => signInFailureResponse({ req, error, headers, collectionSlug, denied, errorTo, errorURL });

  return [
    {
      method: 'get',
      path: '/sign-in/:piece',
      handler: async (req) => {
        const headers = new Headers({ 'cache-control': 'no-store' });
        const method = methodFor(req);
        const params = new URL(req.url!).searchParams;
        const errorTo = params.getAll('errorTo').length === 1 ? params.get('errorTo')! : undefined;
        if (!method) return failure(req, unknownMethod(), headers, { errorTo });
        try {
          const urls = await routeURLs({ req, collectionSlug, method });
          if (params.getAll('returnTo').length > 1 || params.getAll('errorTo').length > 1) {
            throw frogbotError('oauth.state');
          }

          const started = await createOAuthState({
            kv: req.frogbot.kv,
            encryption: req.frogbot.config.connections.encryption,
            piece: method,
            flow: 'login',
            collection: collectionSlug,
            callbackUrl: urls.callbackUrl,
            cookiePrefix: urls.cookiePrefix,
            returnTo: params.get('returnTo') ?? urls.returnTo,
            errorTo,
            req,
          });

          headers.set('set-cookie', started.setCookie);
          headers.set('location', started.authorizationUrl);

          return new Response(null, { status: 302, headers });
        } catch (error) {
          return failure(req, error, headers, { errorTo });
        }
      },
    },
    {
      method: 'get',
      path: '/sign-in/:piece/callback',
      handler: async (req) => {
        const headers = new Headers({ 'cache-control': 'no-store' });
        const method = methodFor(req);
        if (!method) return failure(req, unknownMethod(), headers);
        let denied = false;
        let errorTo: string | undefined;

        try {
          const { callbackUrl, cookiePrefix } = await routeURLs({ req, collectionSlug, method });
          const params = new URL(req.url!).searchParams;
          if (params.getAll('state').length !== 1) throw frogbotError('oauth.state');

          const { intent, clearCookie } = await consumeOAuthState({
            kv: req.frogbot.kv,
            encryption: req.frogbot.config.connections.encryption,
            state: params.get('state')!,
            piece: method,
            flow: 'login',
            collection: collectionSlug,
            callbackUrl,
            cookiePrefix,
            req,
          });

          headers.set('set-cookie', clearCookie);
          errorTo = intent.errorTo;

          if (params.has('error') || params.getAll('code').length !== 1) {
            denied = params.get('error') === 'access_denied';
            throw frogbotError('oauth.tokens');
          }

          const tokens = await exchangeOAuthCode({
            piece: method,
            code: params.get('code')!,
            callbackUrl,
            verifier: intent.verifier,
            signal: req.signal,
          });

          const account = await lookupOAuthAccount({
            piece: method,
            tokens,
            nonce: intent.nonce,
            req,
            signal: req.signal,
          });

          const userId = await resolveSignInIdentity({
            req,
            collectionSlug,
            email: account?.email,
          });

          if (beforeSignIn.length) {
            const user = await req.frogbot.findByID({
              collection: collectionSlug,
              id: userId,
              overrideAccess: true,
              showHiddenFields: true,
              depth: 0,
              req,
            });

            const config = await req.frogbot.config._internal.payloadConfig;
            const collection = config.collections.find(({ slug }) => slug === collectionSlug)!;

            for (const hook of beforeSignIn) {
              const response = await hook({
                collection,
                context: req.context,
                req,
                user,
                method: method.slug,
                returnTo: intent.returnTo,
              });

              if (response) {
                const answer = new Headers(response.headers);
                answer.append('set-cookie', clearCookie);

                return new Response(response.body, {
                  status: response.status,
                  statusText: response.statusText,
                  headers: answer,
                });
              }
            }
          }

          return await finishSignIn({
            req,
            collectionSlug,
            userId,
            method: method.slug,
            returnTo: intent.returnTo,
            headers,
          });
        } catch (error) {
          return failure(req, error, headers, { denied, errorTo });
        }
      },
    },
  ];
}

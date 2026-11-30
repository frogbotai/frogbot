import type { CollectionBeforeSignInHook } from '../../collections/config/types.js';
import {
  consumeOAuthState,
  createOAuthState,
  exchangeOAuthCode,
  isOAuthError,
  lookupOAuthAccount,
} from '../../connections/oauth/index.js';
import type { Endpoint } from '../../endpoints/types.js';
import { frogbotError } from '../../errors/catalog.js';
import { isFrogBotError } from '../../errors/FrogBotError.js';
import type { SignInMethod } from '../../pieces/types.js';
import type { FrogBotRequest } from '../../types/request.js';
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

export function buildSignInEndpoints({
  collectionSlug,
  methods,
  beforeSignIn = [],
}: {
  collectionSlug: string;
  methods: SignInMethod[];
  beforeSignIn?: CollectionBeforeSignInHook[];
}): Endpoint[] {
  if (!methods.length) return [];
  const methodFor = (req: FrogBotRequest) =>
    methods.find(({ slug }) => slug === req.routeParams?.piece);

  const failure = (status: number, headers: Headers) =>
    Response.json(
      {
        error:
          status === 404
            ? 'Sign-in method not found'
            : status === 403
              ? "This app doesn't let new people sign up. Ask an admin to add you."
              : 'Sign-in failed',
      },
      { status, headers },
    );

  return [
    {
      method: 'get',
      path: '/sign-in/:piece',
      handler: async (req) => {
        const headers = new Headers({ 'cache-control': 'no-store' });
        const method = methodFor(req);
        if (!method) return failure(404, headers);
        try {
          const urls = await routeURLs({ req, collectionSlug, method });
          const params = new URL(req.url!).searchParams;
          if (params.getAll('returnTo').length > 1) throw frogbotError('oauth.state');
          const started = await createOAuthState({
            kv: req.frogbot.kv,
            encryption: req.frogbot.config.connections.encryption,
            piece: method,
            flow: 'login',
            collection: collectionSlug,
            callbackUrl: urls.callbackUrl,
            cookiePrefix: urls.cookiePrefix,
            returnTo: params.get('returnTo') ?? urls.returnTo,
            req,
          });

          headers.set('set-cookie', started.setCookie);
          headers.set('location', started.authorizationUrl);

          return new Response(null, { status: 302, headers });
        } catch (error) {
          if (isFrogBotError(error, 'oauth.state')) return failure(400, headers);

          req.frogbot.logger.error(
            { err: error, piece: method.slug },
            '[frogbot] Sign-in could not start',
          );

          return failure(500, headers);
        }
      },
    },
    {
      method: 'get',
      path: '/sign-in/:piece/callback',
      handler: async (req) => {
        const headers = new Headers({ 'cache-control': 'no-store' });
        const method = methodFor(req);
        if (!method) return failure(404, headers);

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

          if (params.has('error') || params.getAll('code').length !== 1) {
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
          return failure(
            isOAuthError(error) ? (error.code === 'oauth.sign-up' ? 403 : 400) : 500,
            headers,
          );
        }
      },
    },
  ];
}

import { oauthCallbackURL } from '../../connections/oauth/callbackUrl.js';
import { consumeOAuthState, createOAuthState } from '../../connections/oauth/state.js';
import { exchangeOAuthCode, lookupOAuthAccount } from '../../connections/oauth/tokens.js';
import type { Endpoint } from '../../endpoints/types.js';
import { frogbotError } from '../../errors/catalog.js';
import type { SignInMethod } from '../../pieces/types.js';
import type { FrogBotRequest } from '../../types/request.js';
import { completeSignIn } from './complete.js';
import { signInFailureResponse } from './failure.js';

const unknownMethod = () => frogbotError('route.not-found', 'No sign-in method at this path.');

export function buildSignInEndpoints({
  collectionSlug,
  methods,
  errorURL,
}: {
  collectionSlug: string;
  methods: SignInMethod[];
  errorURL?: string;
}): Endpoint[] {
  if (!methods.length) return [];
  const methodFor = (req: FrogBotRequest) =>
    methods.find(({ slug }) => slug === req.routeParams?.piece);

  const callbackPath = (method: SignInMethod) => [collectionSlug, 'sign-in', method.slug];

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
          const config = await req.frogbot.config._internal.payloadConfig;
          const callbackUrl = oauthCallbackURL({ config, req, path: callbackPath(method) });

          if (params.getAll('returnTo').length > 1 || params.getAll('errorTo').length > 1) {
            throw frogbotError('oauth.state');
          }

          const started = await createOAuthState({
            kv: req.frogbot.kv,
            encryption: req.frogbot.config.connections.encryption,
            piece: method,
            flow: 'login',
            collection: collectionSlug,
            callbackUrl,
            cookiePrefix: config.cookiePrefix,
            returnTo:
              params.get('returnTo') ??
              (collectionSlug === config.admin.user ? config.routes.admin : '/'),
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
          const config = await req.frogbot.config._internal.payloadConfig;
          const callbackUrl = oauthCallbackURL({ config, req, path: callbackPath(method) });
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
            cookiePrefix: config.cookiePrefix,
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

          return await completeSignIn({
            req,
            collectionSlug,
            method: method.slug,
            email: account?.email,
            claims: account?.claims,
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

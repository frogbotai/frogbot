import { formatAdminURL } from 'payload/shared';

import { continueLook, continuePage } from '../auth/signIn/continuePage.js';
import type { Endpoint } from '../endpoints/types.js';
import { frogbotError, type FrogBotErrorCode } from '../errors/catalog.js';
import { isFrogBotError, withHeaders } from '../errors/FrogBotError.js';
import { pieceInstanceDefinition } from '../pieces/definePiece.js';
import { isPieceSignIn } from '../pieces/oauth.js';
import type { PieceInstance } from '../pieces/types.js';
import type { FrogBotRequest } from '../types/request.js';
import { oauthCallbackURL } from './oauth/callbackUrl.js';
import { isOAuthError } from './oauth/error.js';
import { saveOAuthConnection } from './oauth/save.js';
import { consumeOAuthState, createOAuthState, requireReturnTo } from './oauth/state.js';
import { exchangeOAuthCode } from './oauth/tokens.js';
import { requireUser, routeParam } from './request.js';
import { connectionEntry } from './store.js';
import type { ConnectionHolder, SanitizedConnectionsConfig } from './types.js';

export function buildConnectionOAuthEndpoints({
  connections,
  userSlug,
}: {
  connections: SanitizedConnectionsConfig;
  userSlug: string;
}): Endpoint[] {
  if (!connections.enabled) return [];

  const oauthEntry = (app: string | undefined, slug: string | undefined) => {
    const entry =
      slug === undefined ? undefined : connectionEntry(connections, { app, piece: slug });

    return entry?.oauth && entry.piece.piece === slug ? entry : undefined;
  };

  const notFound = (headers: Headers) => frogbotError('connection.not-found', { headers });

  const oauthFailure = ({
    req,
    error,
    piece,
    headers,
    provider,
  }: {
    req: FrogBotRequest;
    error: unknown;
    piece: PieceInstance;
    headers: Headers;
    provider?: string;
  }) => {
    req.frogbot.logger.warn(
      { err: error, piece: piece.piece },
      '[frogbot] Connection OAuth failed',
    );

    if (!isOAuthError(error)) {
      return isFrogBotError(error)
        ? withHeaders(error, headers)
        : frogbotError('connection.save-failed', {
            detail: "Couldn't link the account.",
            headers,
            cause: error,
          });
    }

    const { label } = pieceInstanceDefinition(piece);
    const data = provider && /^[a-z_]+$/.test(provider) ? { provider } : undefined;
    const details: Partial<Record<string, string>> = {
      'oauth.configuration': "This connection's OAuth setup is incomplete.",
      'oauth.tokens':
        data?.provider === 'access_denied'
          ? `The sign-in was cancelled or denied at ${label}.`
          : `Couldn't finish signing in to ${label}.`,
    };

    return frogbotError(error.code as FrogBotErrorCode, {
      detail: details[error.code] ?? error.message,
      ...(data ? { data } : {}),
      headers,
      cause: error,
    });
  };

  const authorize =
    (slot: boolean): Endpoint['handler'] =>
    async (req) => {
      const headers = new Headers({ 'cache-control': 'no-store' });
      const app = slot ? routeParam(req, 'app') : undefined;
      const entry = slot && !app ? undefined : oauthEntry(app, routeParam(req, 'piece'));
      if (!entry) throw notFound(headers);
      const user = requireUser({ req, userSlug, headers });

      try {
        const config = await req.frogbot.config._internal.payloadConfig;
        const callbackUrl = oauthCallbackURL({
          config,
          req,
          path: [connections.slug!, entry.piece.piece],
        });

        const params = new URL(req.url!).searchParams;
        if (params.getAll('returnTo').length > 1) throw frogbotError('oauth.state');
        const returnTo =
          params.get('returnTo') ??
          formatAdminURL({ adminRoute: config.routes.admin, path: '/settings/connections' });

        const recipe = pieceInstanceDefinition(entry.piece).oauth;
        if (params.getAll('reconnect').length > 1) throw frogbotError('oauth.state');
        if (app !== undefined && params.has('reconnect')) throw frogbotError('oauth.state');
        let reconnect: number | string | undefined;
        if (params.has('reconnect')) {
          const id = params.get('reconnect');
          const row = (await req.frogbot.connections.list({ req })).find(
            (row) => String(row.id) === id && row.piece === entry.piece.piece,
          );

          if (!row) throw notFound(headers);
          reconnect = row.id;
        }

        if (isPieceSignIn(recipe)) {
          const origin = new URL(req.url!).origin;
          const holder: ConnectionHolder =
            app === undefined ? { owner: { id: user.id, collection: userSlug } } : { app };

          const piece = entry.piece;
          const absolute = new URL(requireReturnTo(returnTo, origin), origin).href;
          let location: string;

          try {
            location = await recipe.authorize({
              req,
              returnTo: absolute,
              save: ({ tokens, account }) =>
                saveOAuthConnection({ req, piece, holder, tokens, account, reconnect }),
            });
          } catch (cause) {
            throw isOAuthError(cause) ? cause : frogbotError('oauth.configuration', { cause });
          }

          headers.set('location', location);

          return new Response(null, { status: 302, headers });
        }

        const started = await createOAuthState({
          kv: req.frogbot.kv,
          encryption: connections.encryption,
          piece: entry.piece,
          flow: 'link',
          app,
          collection: userSlug,
          callbackUrl,
          cookiePrefix: config.cookiePrefix,
          returnTo,
          reconnect,
          req,
        });

        headers.set('set-cookie', started.setCookie);
        headers.set('location', started.authorizationUrl);

        return new Response(null, { status: 302, headers });
      } catch (error) {
        throw oauthFailure({ req, error, piece: entry.piece, headers });
      }
    };

  return [
    { method: 'get', path: '/:piece/authorize', handler: authorize(false) },
    {
      method: 'get',
      path: '/:piece/callback',
      handler: async (req) => {
        const headers = new Headers({ 'cache-control': 'no-store' });
        const slug = routeParam(req, 'piece');
        const candidates = [undefined, ...Object.keys(connections.apps)].flatMap((app) => {
          const entry = oauthEntry(app, slug);

          return entry && !isPieceSignIn(pieceInstanceDefinition(entry.piece).oauth)
            ? [{ app, entry }]
            : [];
        });

        if (!candidates.length) throw notFound(headers);

        const params = new URL(req.url!).searchParams;
        let piece = candidates[0].entry.piece;

        try {
          const config = await req.frogbot.config._internal.payloadConfig;
          const callbackUrl = oauthCallbackURL({ config, req, path: [connections.slug!, slug!] });

          if (params.getAll('state').length !== 1) throw frogbotError('oauth.state');

          let consumed;

          for (const { app, entry } of candidates) {
            try {
              consumed = {
                app,
                entry,
                ...(await consumeOAuthState({
                  kv: req.frogbot.kv,
                  encryption: connections.encryption,
                  state: params.get('state')!,
                  piece: entry.piece,
                  flow: 'link',
                  app,
                  collection: userSlug,
                  callbackUrl,
                  cookiePrefix: config.cookiePrefix,
                  req,
                })),
              };

              break;
            } catch (error) {
              if (!isOAuthError(error)) throw error;
            }
          }

          if (!consumed) throw frogbotError('oauth.state');
          const { app, entry, intent, clearCookie } = consumed;
          piece = entry.piece;

          headers.set('set-cookie', clearCookie);

          if (params.has('error') || params.getAll('code').length !== 1) {
            throw frogbotError('oauth.tokens');
          }

          const owner = intent.owner!;
          const user = await req.frogbot.findByID({
            collection: owner.collection,
            id: owner.id,
            depth: 0,
            overrideAccess: true,
            disableErrors: true,
          });

          if (!user) throw frogbotError('oauth.state');

          const tokens = await exchangeOAuthCode({
            piece: entry.piece,
            code: params.get('code')!,
            callbackUrl,
            verifier: intent.verifier,
            signal: req.signal,
          });

          await saveOAuthConnection({
            req,
            piece: entry.piece,
            holder: app === undefined ? { owner } : { app },
            tokens,
            nonce: intent.nonce,
            reconnect: intent.reconnect,
          });

          return continuePage({
            returnTo: intent.returnTo,
            look: continueLook({
              config,
              collectionSlug: owner.collection,
              returnTo: intent.returnTo,
              headers: req.headers,
            }),
            lang: req.i18n.language,
            t: req.t,
            headers,
          });
        } catch (error) {
          throw oauthFailure({
            req,
            error,
            piece,
            headers,
            provider: params.get('error') ?? undefined,
          });
        }
      },
    },
    { method: 'get', path: '/app/:app/:piece/authorize', handler: authorize(true) },
  ];
}

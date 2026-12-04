import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { z } from 'zod';

import { frogbotError } from '../../errors/catalog.js';
import type { KV } from '../../kv/types.js';
import { pieceInstanceRuntime } from '../../pieces/definePiece.js';
import { urlRecipe } from '../../pieces/oauth.js';
import type { PieceInstance } from '../../pieces/types.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { CredentialEncryption } from '../encryption.js';
import { oauthEndpoints } from './discovery.js';
import { oauthScopes } from './scopes.js';

const lifetime = 600_000;
const randomValue = () => randomBytes(32).toString('base64url');
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const randomSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const stateSchema = z.object({
  state: randomSchema,
  flow: z.enum(['link', 'login']),
  piece: z.string().min(1),
  instance: z.string().min(1),
  clientId: z.string().min(1),
  collection: z.string().min(1),
  callbackUrl: z.string(),
  returnTo: z.string(),
  errorTo: z.string().optional(),
  app: z.string().min(1).optional(),
  owner: z
    .object({
      id: z.union([z.string().refine((value) => value.trim().length > 0), z.number().int().safe()]),
      collection: z.string().min(1),
    })
    .optional(),
  reconnect: z
    .union([z.string().refine((value) => value.trim().length > 0), z.number().int().safe()])
    .optional(),
  browser: z.string().regex(/^[a-f0-9]{64}$/),
  verifier: randomSchema.optional(),
  nonce: randomSchema.optional(),
  issuedAt: z.number().finite(),
  expiresAt: z.number().finite(),
});

export type OAuthState = z.infer<typeof stateSchema>;

export type OAuthStateBinding = {
  flow: OAuthState['flow'];
  piece: PieceInstance;
  /** The app slot a link flow saves to; none for a user's own account. */
  app?: string;
  collection: string;
  callbackUrl: string;
  cookiePrefix: string;
};

export type OAuthStateStorage = {
  kv: Pick<KV, 'get' | 'setIfAbsent'>;
  encryption: CredentialEncryption;
};

function callbackURL(value: string): URL {
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.hash) {
    throw frogbotError('oauth.configuration');
  }

  return url;
}

/** `value` as a path on `callbackUrl`'s origin; throws `oauth.state` for any other origin. */
export function safeReturnTo(value: string, callbackUrl: string): string {
  const base = callbackURL(callbackUrl);
  const url = new URL(value, base.origin);
  if (
    !value ||
    value !== value.trim() ||
    /[\\\p{Cc}]/u.test(value) ||
    url.origin !== base.origin ||
    url.pathname.startsWith('//') ||
    url.username ||
    url.password
  ) {
    throw frogbotError('oauth.state');
  }

  return `${url.pathname}${url.search}${url.hash}`;
}

function cookieName(cookiePrefix: string, state: string, callbackUrl: string): string {
  return `${callbackURL(callbackUrl).protocol === 'https:' ? '__Host-' : ''}${cookiePrefix}-oauth-${state}`;
}

function cookie(
  cookiePrefix: string,
  state: string,
  callbackUrl: string,
  value: string,
  maxAge: number,
): string {
  return `${cookieName(cookiePrefix, state, callbackUrl)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${callbackURL(callbackUrl).protocol === 'https:' ? '; Secure' : ''}`;
}

export async function createOAuthState({
  kv,
  encryption,
  piece,
  flow,
  app,
  collection,
  callbackUrl,
  cookiePrefix,
  returnTo,
  errorTo,
  reconnect,
  req,
}: OAuthStateStorage &
  OAuthStateBinding & {
    returnTo: string;
    /** Where a failed sign-in sends the browser instead of the collection's default; a path on the callback's origin. */
    errorTo?: string;
    /** The linked row a link flow saves onto; the provider must return that row's account. */
    reconnect?: number | string;
    req: Pick<FrogBotRequest, 'user'>;
  }): Promise<{ state: string; authorizationUrl: string; setCookie: string }> {
  const recipe = urlRecipe(pieceInstanceRuntime(piece).definition);
  const client = piece.oauth;
  if (!recipe || !client) throw frogbotError('oauth.configuration');

  const callback = callbackURL(callbackUrl).href;
  const state = randomValue();
  const browser = randomValue();
  const verifier = recipe.pkce ? randomValue() : undefined;
  const nonce = recipe.issuer === undefined ? undefined : randomValue();
  const issuedAt = Date.now();
  const data = stateSchema.parse({
    state,
    flow,
    piece: piece.piece,
    instance: piece.slug,
    clientId: client.clientId,
    collection,
    callbackUrl: callback,
    returnTo: safeReturnTo(returnTo, callback),
    errorTo: errorTo === undefined ? undefined : safeReturnTo(errorTo, callback),
    app,
    owner:
      flow === 'link' && req.user
        ? { id: req.user.id, collection: req.user.collection }
        : undefined,
    reconnect: flow === 'link' ? reconnect : undefined,
    browser: digest(browser),
    verifier,
    nonce,
    issuedAt,
    expiresAt: issuedAt + lifetime,
  });

  if (
    (flow === 'link' && (!data.owner || data.owner.collection !== collection)) ||
    (flow === 'login' && app !== undefined)
  ) {
    throw frogbotError('oauth.state');
  }

  const url = callbackURL((await oauthEndpoints(recipe)).authorizationUrl);
  const reserved = new Set([
    'state',
    'redirect_uri',
    'redirect',
    'code_challenge',
    'code_challenge_method',
    'code_verifier',
    'nonce',
    'client_id',
    'response_type',
    'scope',
  ]);

  for (const key of reserved) url.searchParams.delete(key);

  for (const [key, value] of Object.entries(recipe.params ?? {})) {
    if (!reserved.has(key)) url.searchParams.set(key, value);
  }

  url.searchParams.set('client_id', client.clientId);
  url.searchParams.set('redirect_uri', callback);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);
  url.searchParams.set('scope', oauthScopes(piece).join(recipe.scopeSeparator ?? ' '));
  if (nonce) url.searchParams.set('nonce', nonce);
  if (verifier) {
    url.searchParams.set(
      'code_challenge',
      createHash('sha256').update(verifier).digest('base64url'),
    );

    url.searchParams.set('code_challenge_method', 'S256');
  }

  const encrypted = await encryption.encrypt(JSON.stringify(data));
  if (!(await kv.setIfAbsent(`oauth:state:${state}`, encrypted, { ttl: lifetime }))) {
    throw frogbotError('oauth.state');
  }

  return {
    state,
    authorizationUrl: url.href,
    setCookie: cookie(cookiePrefix, state, callback, browser, lifetime / 1000),
  };
}

export async function consumeOAuthState({
  kv,
  encryption,
  state,
  piece,
  flow,
  app,
  collection,
  callbackUrl,
  cookiePrefix,
  req,
}: OAuthStateStorage &
  OAuthStateBinding & {
    state: string;
    req: Pick<FrogBotRequest, 'headers' | 'user'>;
  }): Promise<{ intent: OAuthState; clearCookie: string }> {
  try {
    randomSchema.parse(state);
    const encrypted = await kv.get(`oauth:state:${state}`);
    if (typeof encrypted !== 'string') throw frogbotError('oauth.state');
    const intent = stateSchema.parse(JSON.parse(await encryption.decrypt(encrypted)));
    const now = Date.now();

    if (
      intent.state !== state ||
      intent.flow !== flow ||
      intent.app !== app ||
      intent.piece !== piece.piece ||
      intent.instance !== piece.slug ||
      intent.clientId !== piece.oauth?.clientId ||
      intent.collection !== collection ||
      intent.callbackUrl !== callbackURL(callbackUrl).href ||
      intent.returnTo !== safeReturnTo(intent.returnTo, intent.callbackUrl) ||
      (intent.errorTo !== undefined &&
        intent.errorTo !== safeReturnTo(intent.errorTo, intent.callbackUrl)) ||
      intent.issuedAt > now ||
      intent.expiresAt <= now ||
      intent.expiresAt <= intent.issuedAt ||
      intent.expiresAt - intent.issuedAt > lifetime ||
      Boolean(intent.verifier) !==
        Boolean(urlRecipe(pieceInstanceRuntime(piece).definition)?.pkce) ||
      Boolean(intent.nonce) !==
        (urlRecipe(pieceInstanceRuntime(piece).definition)?.issuer !== undefined) ||
      (flow === 'login' && (intent.owner || intent.reconnect !== undefined)) ||
      (flow === 'link' && (!intent.owner || intent.owner.collection !== collection))
    ) {
      throw frogbotError('oauth.state');
    }

    if (
      flow === 'link' &&
      req.user &&
      (req.user.collection !== intent.owner!.collection ||
        String(req.user.id) !== String(intent.owner!.id))
    ) {
      throw frogbotError('oauth.state');
    }

    const name = cookieName(cookiePrefix, state, intent.callbackUrl);
    const values = (req.headers.get('cookie') ?? '')
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part.startsWith(`${name}=`));

    if (values.length !== 1) throw frogbotError('oauth.state');

    const browser = randomSchema.parse(values[0].slice(name.length + 1));
    if (!timingSafeEqual(Buffer.from(intent.browser, 'hex'), Buffer.from(digest(browser), 'hex'))) {
      throw frogbotError('oauth.state');
    }

    if (!(await kv.setIfAbsent(`oauth:consumed:${state}`, true, { ttl: lifetime }))) {
      throw frogbotError('oauth.state');
    }

    if (intent.expiresAt <= Date.now()) throw frogbotError('oauth.state');

    return { intent, clearCookie: cookie(cookiePrefix, state, intent.callbackUrl, '', 0) };
  } catch {
    throw frogbotError('oauth.state');
  }
}

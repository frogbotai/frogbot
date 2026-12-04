import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import type { CacheProvider } from '@node-saml/node-saml';
import type { FrogBotRequest, KV } from 'frogbot';
import { toPayloadRequest } from 'frogbot/internal';

import { samlError } from './errors.js';

/** How long a started sign-in may take at the IdP. */
export const FLOW_TTL = 600_000;

/** How long the finish link stays usable after the ACS accepted a response. */
export const FINISH_TTL = 120_000;

const randomValue = () => randomBytes(32).toString('base64url');

const digest = (value: string) => createHash('sha256').update(value).digest('hex');

/** A 43-character base64url value, as `randomValue` makes. */
export const isRandomValue = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);

/** The URLs of one SAML instance, all on `serverURL`. */
export type SamlURLs = {
  origin: string;
  base: string;
  entityId: string;
  acs: string;
  finish: string;
  start: string;
  secure: boolean;
  cookiePrefix: string;
  adminRoute: string;
  isAdminCollection: boolean;
};

/** This instance's URLs, read from the app's config at request time. */
export function samlURLs(req: FrogBotRequest, collection: string, slug: string): SamlURLs {
  const { config } = toPayloadRequest(req).payload;
  const origin = new URL(config.serverURL).origin;
  const api = config.routes.api.replace(/\/+$/, '');
  const base = `${api}/${encodeURIComponent(collection)}/saml/${encodeURIComponent(slug)}`;

  return {
    origin,
    base,
    entityId: `${origin}${base}/metadata`,
    acs: `${origin}${base}/acs`,
    finish: `${origin}${base}/finish`,
    start: `${origin}${base}`,
    secure: new URL(origin).protocol === 'https:',
    cookiePrefix: config.cookiePrefix || 'payload',
    adminRoute: config.routes.admin,
    isAdminCollection: config.admin.user === collection,
  };
}

const cookieName = (urls: SamlURLs, state: string) =>
  `${urls.secure ? '__Host-' : ''}${urls.cookiePrefix}-saml-${state}`;

function cookie(urls: SamlURLs, state: string, value: string, maxAge: number): string {
  return `${cookieName(urls, state)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${urls.secure ? '; Secure' : ''}`;
}

/** The `set-cookie` value that removes a flow's cookie. */
export const clearFlowCookie = (urls: SamlURLs, state: string) => cookie(urls, state, '', 0);

/** A started sign-in, stored encrypted in KV under its state until the ACS consumes it. */
export type SamlFlow = {
  state: string;
  requestId: string;
  browser: string;
  returnTo: string;
  collection: string;
  slug: string;
  expiresAt: number;
};

/** What the ACS verified, stored encrypted under a one-time finish ID for the same-site GET. */
export type SamlFinish = {
  state: string;
  browser: string;
  returnTo: string;
  collection: string;
  slug: string;
  email: string;
  subject?: string;
  expiresAt: number;
};

const flowKey = (state: string) => `saml:flow:${state}`;

const finishKey = (id: string) => `saml:finish:${id}`;

async function put(req: FrogBotRequest, key: string, value: object, ttl: number): Promise<void> {
  const encrypted = await req.frogbot.config.connections.encryption.encrypt(JSON.stringify(value));
  if (!(await req.frogbot.kv.setIfAbsent(key, encrypted, { ttl }))) throw samlError('saml.flow');
}

async function take(req: FrogBotRequest, key: string): Promise<Record<string, unknown>> {
  const encrypted = await req.frogbot.kv.get(key);
  if (typeof encrypted !== 'string') throw samlError('saml.flow');
  if (!(await req.frogbot.kv.setIfAbsent(`${key}:used`, true, { ttl: FLOW_TTL }))) {
    throw samlError('saml.flow');
  }

  await req.frogbot.kv.delete(key);

  try {
    const value: unknown = JSON.parse(
      await req.frogbot.config.connections.encryption.decrypt(encrypted),
    );

    if (!value || typeof value !== 'object') throw new Error();

    return value as Record<string, unknown>;
  } catch {
    throw samlError('saml.flow');
  }
}

/** Starts a sign-in: stores the flow and returns its state, request ID and browser cookie. */
export async function createFlow({
  req,
  urls,
  collection,
  slug,
  returnTo,
}: {
  req: FrogBotRequest;
  urls: SamlURLs;
  collection: string;
  slug: string;
  returnTo: string;
}): Promise<{ flow: SamlFlow; setCookie: string }> {
  const state = randomValue();
  const browser = randomValue();
  const flow: SamlFlow = {
    state,
    requestId: `_${state}`,
    browser: digest(browser),
    returnTo,
    collection,
    slug,
    expiresAt: Date.now() + FLOW_TTL,
  };

  await put(req, flowKey(state), flow, FLOW_TTL);

  return { flow, setCookie: cookie(urls, state, browser, FLOW_TTL / 1000) };
}

/** Consumes the flow `RelayState` names. Throws `saml.flow` if it is unknown, used, expired or another instance's. */
export async function consumeFlow({
  req,
  state,
  collection,
  slug,
}: {
  req: FrogBotRequest;
  state: unknown;
  collection: string;
  slug: string;
}): Promise<SamlFlow> {
  if (!isRandomValue(state)) throw samlError('saml.flow');

  const flow = (await take(req, flowKey(state))) as Partial<SamlFlow>;

  if (
    flow.state !== state ||
    flow.requestId !== `_${state}` ||
    flow.collection !== collection ||
    flow.slug !== slug ||
    typeof flow.browser !== 'string' ||
    typeof flow.returnTo !== 'string' ||
    typeof flow.expiresAt !== 'number' ||
    flow.expiresAt <= Date.now()
  ) {
    throw samlError('saml.flow');
  }

  return flow as SamlFlow;
}

/** Stores a verified identity under a new one-time finish ID. */
export async function createFinish(
  req: FrogBotRequest,
  finish: Omit<SamlFinish, 'expiresAt'>,
): Promise<string> {
  const id = randomValue();

  await put(req, finishKey(id), { ...finish, expiresAt: Date.now() + FINISH_TTL }, FINISH_TTL);

  return id;
}

/**
 * Consumes a finish ID and checks the browser holds the flow's cookie. Always returns the
 * `set-cookie` that clears that cookie once the record is read, so a refusal clears it too.
 */
export async function consumeFinish({
  req,
  urls,
  id,
  collection,
  slug,
  headers,
}: {
  req: FrogBotRequest;
  urls: SamlURLs;
  id: unknown;
  collection: string;
  slug: string;
  headers: Headers;
}): Promise<SamlFinish> {
  if (!isRandomValue(id)) throw samlError('saml.flow');

  const finish = (await take(req, finishKey(id))) as Partial<SamlFinish>;
  if (!isRandomValue(finish.state)) throw samlError('saml.flow');

  headers.append('set-cookie', clearFlowCookie(urls, finish.state));

  const name = cookieName(urls, finish.state);
  const values = (req.headers.get('cookie') ?? '')
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${name}=`))
    .map((part) => part.slice(name.length + 1));

  if (
    values.length !== 1 ||
    !isRandomValue(values[0]) ||
    typeof finish.browser !== 'string' ||
    !/^[a-f0-9]{64}$/.test(finish.browser) ||
    !timingSafeEqual(Buffer.from(finish.browser, 'hex'), Buffer.from(digest(values[0]), 'hex')) ||
    finish.collection !== collection ||
    finish.slug !== slug ||
    typeof finish.email !== 'string' ||
    typeof finish.returnTo !== 'string' ||
    typeof finish.expiresAt !== 'number' ||
    finish.expiresAt <= Date.now()
  ) {
    throw samlError('saml.flow');
  }

  return finish as SamlFinish;
}

/**
 * node-saml's cache on FrogBot's shared KV: pending request IDs, consumed once, and assertion IDs
 * kept until they expire. `setIfAbsent` makes both one-time across servers.
 */
export function kvCacheProvider(
  kv: Pick<KV, 'delete' | 'get' | 'set' | 'setIfAbsent'>,
  namespace: string,
): CacheProvider {
  const key = (id: string) => `saml:cache:${namespace}:${id}`;

  return {
    saveAsync: async (id, value) => {
      await kv.set(key(id), value, { ttl: FLOW_TTL });

      return { value, createdAt: Date.now() };
    },
    getAsync: async (id) => {
      const value = await kv.get(key(id));

      return typeof value === 'string' ? value : null;
    },
    removeAsync: async (id) => {
      if (id === null) return null;

      const value = await kv.get(key(id));
      await kv.delete(key(id));

      return typeof value === 'string' ? value : null;
    },
    consumeAsync: async (id) => {
      const value = await kv.get(key(id));
      if (typeof value !== 'string') return null;
      if (!(await kv.setIfAbsent(`${key(id)}:used`, true, { ttl: FLOW_TTL }))) return null;

      await kv.delete(key(id));

      return value;
    },
    saveIfAbsentAsync: (id, value, expiresAtMs) =>
      kv.setIfAbsent(key(`assertion:${id}`), value, {
        ttl: Math.max(1_000, expiresAtMs - Date.now()),
      }),
  };
}

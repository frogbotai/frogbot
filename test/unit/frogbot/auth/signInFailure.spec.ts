import { LockedAuth, UnverifiedEmail } from 'payload';
import { describe, expect, it, vi } from 'vitest';

import { failurePage } from '../../../../packages/frogbot/src/auth/signIn/continuePage.js';
import {
  isNavigation,
  SIGN_IN_FAILURES,
  signInFailure,
  signInFailureResponse,
} from '../../../../packages/frogbot/src/auth/signIn/failure.js';
import { validateSignIn } from '../../../../packages/frogbot/src/auth/signIn/validate.js';
import type { CollectionConfig } from '../../../../packages/frogbot/src/collections/config/types.js';
import { frogbotError } from '../../../../packages/frogbot/src/errors/catalog.js';

describe('sign-in failure codes', () => {
  it.each([
    ['oauth.sign-up', frogbotError('oauth.sign-up'), 'sign_up_closed'],
    ['oauth.state', frogbotError('oauth.state'), 'expired'],
    ['auth.unverified-email', frogbotError('auth.unverified-email'), 'unverified_email'],
    [
      "Payload's UnverifiedEmail",
      new UnverifiedEmail({ t: (key: string) => key }),
      'unverified_email',
    ],
    ['oauth.tokens', frogbotError('oauth.tokens'), 'failed'],
    ['oauth.configuration', frogbotError('oauth.configuration'), 'failed'],
    ['oauth.account', frogbotError('oauth.account'), 'failed'],
    ['oauth.claims', frogbotError('oauth.claims'), 'access_denied'],
    ['route.not-found', frogbotError('route.not-found'), 'failed'],
    ['a locked account', new LockedAuth(), 'failed'],
    ['an unknown error', new Error('private detail'), 'failed'],
  ])('maps %s to one fixed code', (_, error, code) => {
    expect(signInFailure(error)).toBe(code);
    expect(Object.keys(SIGN_IN_FAILURES)).toContain(code);
  });

  it("maps the provider's access_denied over the error it threw", () => {
    expect(signInFailure(frogbotError('oauth.tokens'), true)).toBe('access_denied');
  });
});

describe('browser navigation', () => {
  it.each([
    [{ 'sec-fetch-mode': 'navigate' }, true],
    [{ accept: 'text/html,application/xhtml+xml,*/*;q=0.8' }, true],
    [{ accept: 'application/json, TEXT/HTML;q=0.1' }, true],
    [{ 'sec-fetch-mode': 'cors', accept: '*/*' }, false],
    [{ accept: 'application/json' }, false],
    [{ accept: 'text/html-fragment' }, false],
    [{ accept: 'application/xtext/html' }, false],
    [{}, false],
  ])('%j is a navigation: %s', (headers, expected) => {
    expect(isNavigation(new Headers(headers))).toBe(expected);
  });
});

describe('sign-in failure page', () => {
  it('shows the escaped message and a link back, at the given status, with a hashed style and no script', async () => {
    const headers = new Headers({ 'cache-control': 'no-store' });
    const response = failurePage({
      message: 'Nope <b>"x"</b>',
      back: 'Back & home',
      lang: 'ar',
      status: 403,
      headers,
    });

    const html = await response.text();

    expect(response.status).toBe(403);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('content-security-policy')).toMatch(/style-src 'sha256-[^']+'$/);
    expect(html).toContain('dir="rtl"');
    expect(html).toContain('<p>Nope &#60;b&#62;&#34;x&#34;&#60;/b&#62;</p>');
    expect(html).toContain('<a href="/">Back &#38; home</a>');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('refresh');
  });
});

describe('signInErrorURL', () => {
  const collection = (signInErrorURL: unknown): CollectionConfig => ({
    slug: 'people',
    auth: { signIn: [], signInErrorURL } as CollectionConfig['auth'],
    fields: [],
  });

  it.each([
    'https://evil.example/x',
    '//evil.example/x',
    '/\\evil.example/x',
    '/x\ty',
    '/x ',
    'relative',
    7,
  ])('refuses %j, which is not a path on this site', (value) => {
    expect(() => validateSignIn(collection(value))).toThrow(
      "Collection 'people' signInErrorURL must be a path on this site",
    );
  });

  it('accepts a path with a query', () => {
    expect(validateSignIn(collection('/sign-in-error?from=app'))).toEqual([]);
  });
});

describe('sign-in failure destination', () => {
  type Setup = {
    users?: boolean;
    disableLocalStrategy?: boolean;
    findOne?: () => Promise<unknown>;
  };

  const location = async (
    { users = false, disableLocalStrategy = false, findOne }: Setup,
    options: { errorTo?: string; errorURL?: string; collectionSlug?: string } = {},
  ) => {
    const config = {
      serverURL: 'https://app.example',
      routes: { admin: '/admin', api: '/api' },
      admin: { user: 'users', routes: { login: '/login', createFirstUser: '/create-first-user' } },
      collections: [
        { slug: 'users', auth: { disableLocalStrategy } },
        { slug: 'members', auth: {} },
      ],
    };

    const db = { findOne: vi.fn(findOne ?? (() => Promise.resolve(users ? { id: 1 } : null))) };
    const req = {
      url: 'https://app.example/api/users/sign-in/okta/callback',
      headers: new Headers({ 'sec-fetch-mode': 'navigate' }),
      t: (key: string) => key,
      i18n: { language: 'en' },
      frogbot: {
        logger: { error: () => {}, info: () => {} },
        db,
        config: { _internal: { payloadConfig: Promise.resolve(config) } },
      },
    } as never;

    const response = await signInFailureResponse({
      req,
      error: frogbotError('oauth.tokens'),
      headers: new Headers({ 'cache-control': 'no-store' }),
      collectionSlug: options.collectionSlug ?? 'users',
      errorTo: options.errorTo,
      errorURL: options.errorURL,
    });

    return { location: response.headers.get('location'), findOne: db.findOne };
  };

  const locked = () => Promise.reject(new Error('database is locked'));

  it('redirects to a valid errorTo without looking up users, even when the lookup would throw', async () => {
    const result = await location({ findOne: locked }, { errorTo: '/sign-in-error' });

    expect(result.location).toBe('/sign-in-error?error=failed');
    expect(result.findOne).not.toHaveBeenCalled();
  });

  it('falls back to the login page when the user lookup throws', async () => {
    expect((await location({ findOne: locked })).location).toBe('/admin/login?error=failed');
  });

  it.each([
    ['a user exists', { users: true }],
    ['local strategy is off', { disableLocalStrategy: true }],
  ])('skips an errorTo of create-first-user when %s', async (_, setup) => {
    expect((await location(setup, { errorTo: '/admin/create-first-user' })).location).toBe(
      '/admin/login?error=failed',
    );
  });

  it.each([
    ['errorTo', { errorTo: '/admin/login?from=app' }],
    ['signInErrorURL', { errorURL: '/admin/login?from=app' }],
  ])(
    'sends an explicit %s of the login page to create-first-user on a fresh app',
    async (_, options) => {
      expect((await location({}, options)).location).toBe(
        '/admin/create-first-user?from=app&error=failed',
      );
    },
  );

  it('treats the login page with a trailing slash as the login page', async () => {
    expect(
      (await location({ users: true }, { errorTo: '/admin/login/', collectionSlug: 'members' }))
        .location,
    ).toBe('/admin/login/?error=failed');
  });
});

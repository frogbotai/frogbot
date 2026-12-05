import type {
  AuthStrategyFunctionArgs as PayloadAuthStrategyFunctionArgs,
  IncomingAuthType,
} from 'payload';

import type { FrogBot } from '../frogbot.js';
import type { SignInMethod } from '../pieces/types.js';
import type { CollectionSlug, TypedCollection, TypedUser } from '../types/generated.js';
import type { FrogBotRequest } from '../types/request.js';

type AuthEmailTemplate = (args: {
  req: FrogBotRequest;
  token: string;
  user: unknown;
}) => string | Promise<string>;

export type AuthEmail = {
  generateEmailHTML?: AuthEmailTemplate;
  generateEmailSubject?: AuthEmailTemplate;
};

export interface AuthConfig {
  signIn?: SignInMethod[];
  /**
   * A page on this site where a browser lands after a failed sign-in, with `?error=<code>` added.
   * It must not need a signed-in user. Without it, the admin collection returns to the admin login
   * page and other collections get FrogBot's own page. A sign-in's `errorTo` wins over it.
   */
  signInErrorURL?: string;
  depth?: number;
  tokenExpiration?: number;
  verify?: boolean | AuthEmail;
  forgotPassword?: Pick<
    NonNullable<IncomingAuthType['forgotPassword']>,
    'expiration' | 'minRequestInterval'
  > &
    AuthEmail;
  removeTokenFromResponses?: IncomingAuthType['removeTokenFromResponses'];
  maxLoginAttempts?: number;
  lockTime?: number;
  loginWithUsername?:
    boolean | { allowEmailLogin?: boolean; requireEmail?: boolean; requireUsername?: boolean };
  /**
   * Disable the built-in email/password strategy. Only set this when auth is
   * fully replaced by a custom strategy or an OAuth provider.
   */
  disableLocalStrategy?: true | { enableFields?: true; optionalPassword?: true };
  cookies?: {
    secure?: boolean;
    sameSite?: 'lax' | 'strict' | 'none';
    domain?: string;
  };
  useSessions?: boolean;
  /**
   * Seconds a session may last from sign-in. Refresh never extends a session past it and answers
   * 401 after it, and a `refresh` hook's token that outlives it is refused. Needs `useSessions`
   * and must be at least `tokenExpiration`.
   */
  maxSessionAge?: number;
  strategies?: AuthStrategy[];
}

export type AuthStrategyFunctionArgs = Omit<PayloadAuthStrategyFunctionArgs, 'payload' | 'req'> & {
  frogbot: FrogBot;
  req?: FrogBotRequest;
};

export type AuthStrategyResult = {
  responseHeaders?: Headers;
  user: (TypedUser & { _strategy?: string; collection?: string }) | null;
};

export type AuthStrategyFunction = (
  args: AuthStrategyFunctionArgs,
) => AuthStrategyResult | Promise<AuthStrategyResult>;

export type AuthStrategy = {
  authenticate: AuthStrategyFunction;
  name: string;
};

/** Identifier accepted by ID-keyed operations. Mongo collections key by
 *  string; SQL collections key by number; Payload accepts both. */
export type DocID = string | number;

type CommonArgs = {
  context?: Record<string, unknown>;
  depth?: number;
  disableErrors?: boolean;
  fallbackLocale?: string;
  locale?: string;
  overrideAccess?: boolean;
  populate?: Record<string, unknown>;
  req?: FrogBotRequest;
  showHiddenFields?: boolean;
  user?: unknown;
};

export type LoginArgs<TSlug extends CollectionSlug> = CommonArgs & {
  collection: TSlug;
  data: { email: string; password: string };
};

export type LoginResult<TSlug extends CollectionSlug> = {
  exp?: number;
  token?: string;
  user?: TypedCollection<TSlug>;
};

export type ForgotPasswordArgs<TSlug extends CollectionSlug> = CommonArgs & {
  collection: TSlug;
  data: { email: string };
  disableEmail?: boolean;
  expiration?: number;
};

export type ResetPasswordArgs<TSlug extends CollectionSlug> = CommonArgs & {
  collection: TSlug;
  data: { password: string; token: string };
};

export type ResetPasswordResult = {
  token?: string;
  user: Record<string, unknown>;
};

export type VerifyEmailArgs<TSlug extends CollectionSlug> = CommonArgs & {
  collection: TSlug;
  token: string;
};

export type UnlockArgs<TSlug extends CollectionSlug> = CommonArgs & {
  collection: TSlug;
  data: { email: string };
};

export type AuthArgs = {
  /** Let auth strategies return `responseHeaders`, such as a refreshed cookie. */
  canSetHeaders?: boolean;
  headers: Request['headers'];
  req?: FrogBotRequest;
};

export type AuthResult = {
  permissions: Record<string, unknown>;
  responseHeaders?: Headers;
  user: TypedUser | null;
};

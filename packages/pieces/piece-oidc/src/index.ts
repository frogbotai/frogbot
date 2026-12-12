import type { AdminIcon } from 'frogbot';
import {
  definePiece,
  discoverOidc,
  frogbotError,
  type OAuthTokens,
  type PieceOAuthAccount,
  type PieceOAuthRecipe,
  requestIdFor,
} from 'frogbot/pieces';
import { z } from 'zod';

/** Options for an OpenID Connect sign-in method. */
export type OidcOptions = {
  /** The provider's issuer URL, exactly as its discovery document names it. */
  issuer: string;
  oauth: { clientId: string; clientSecret: string };
  /** The method's route segment, `/api/<collection>/sign-in/<slug>`. Defaults to `oidc`. */
  slug?: string;
  /** The button text after "Continue with". Defaults to `SSO`. */
  label?: string;
  /**
   * The button's icon: a built-in icon name such as `key-round`, or a component path such as
   * `./src/components/AcmeMark#AcmeMark`. Defaults to none.
   */
  icon?: AdminIcon;
  /**
   * Accept the provider's email when it sends no `email_verified` claim. An email marked
   * unverified is still refused. Only for a provider whose directory you control, where people
   * can't set an email they don't own.
   */
  trustEmail?: boolean;
  /**
   * Claims to pass to the collection's `beforeSignIn` hooks, such as `['groups']`, read from the
   * checked ID token, else from userinfo. A sign-in that has neither, or sends `groups` that isn't
   * a list of names, is refused.
   */
  claims?: string[];
  /**
   * The provider claim read as `groups` when `claims` lists `groups`, such as
   * `https://acme.com/groups` for an Auth0 namespaced claim or `roles` for Entra ID app roles.
   * Defaults to `groups`.
   */
  groupsClaim?: string;
  /**
   * Scopes to request besides `openid email profile`, such as `['groups']` for a provider whose
   * groups claim needs a scope. None are added on their own.
   */
  scopes?: string[];
};

export const oidcScopes = { openid: 'openid', email: 'email', profile: 'profile' } as const;

type OidcLogger = { warn: (fields: Record<string, unknown>, message: string) => void };

function names(option: 'claims' | 'scopes', value: unknown): string[] {
  if (value === undefined) return [];
  if (
    !Array.isArray(value) ||
    !value.every((name) => typeof name === 'string' && /^\S+$/.test(name)) ||
    new Set(value).size !== value.length
  ) {
    throw new Error(`\`${option}\` must be a list of distinct, non-empty names without spaces.`);
  }

  return value;
}

function name(option: 'groupsClaim', value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !/^\S+$/.test(value)) {
    throw new Error(`\`${option}\` must be a non-empty name without spaces.`);
  }

  return value;
}

const oidcAuth = z.object({ accessToken: z.string().min(1).meta({ secret: true }) });

const userinfoSchema = z.object({
  sub: z.string().trim().min(1),
  email: z
    .string()
    .min(1)
    .refine((email) => email === email.trim()),
  email_verified: z.union([z.boolean(), z.enum(['true', 'false'])]).optional(),
  name: z.string().optional(),
});

const idTokenSchema = z.object({
  iss: z.string(),
  sub: z.string(),
  aud: z.union([z.string(), z.array(z.string())]),
  azp: z.string().optional(),
  exp: z.number(),
  nonce: z.string().optional(),
});

const claimSet = z.record(z.string(), z.unknown());

function idTokenClaims(idToken: unknown) {
  if (typeof idToken !== 'string') return undefined;
  const [, payload] = idToken.split('.');
  try {
    const sent = claimSet.parse(JSON.parse(Buffer.from(payload ?? '', 'base64url').toString()));

    return { ...idTokenSchema.parse(sent), sent };
  } catch {
    return undefined;
  }
}

const present = (sent: Record<string, unknown>, claim: string) =>
  Object.hasOwn(sent, claim) && sent[claim] !== null && sent[claim] !== undefined;

/**
 * Reads the signed-in person from the issuer's userinfo endpoint, after checking the token
 * response's ID token was issued by `issuer` to `clientId`, is unexpired, and names the same
 * person. The ID token came straight from the token endpoint over TLS, so its signature isn't
 * checked (OpenID Connect Core 3.1.3.7). Each requested claim comes from that checked ID token,
 * else from userinfo, and the fix for a refused one goes to `logger`, not the error.
 */
export async function oidcAccount({
  issuer,
  clientId,
  tokens,
  nonce,
  trustEmail = false,
  claims = [],
  groupsClaim = 'groups',
  label = issuer,
  logger,
  signal,
}: {
  issuer: string;
  clientId: string;
  tokens: OAuthTokens;
  /** The `nonce` the sign-in sent; the ID token must carry it. */
  nonce: string | undefined;
  trustEmail?: boolean;
  /** Claims to return, from the ID token or else userinfo; a missing one refuses the sign-in. */
  claims?: readonly string[];
  /** The provider claim read as `groups`. Defaults to `groups`. */
  groupsClaim?: string;
  /** The provider's name in the error for a refused claim. Defaults to `issuer`. */
  label?: string;
  logger?: OidcLogger;
  signal?: AbortSignal;
}): Promise<PieceOAuthAccount & { email: string }> {
  const { userinfo_endpoint: userinfo } = await discoverOidc(issuer);
  if (!userinfo) throw new Error(`${issuer} has no userinfo endpoint.`);
  if (!tokens.access_token || tokens.token_type?.toLowerCase() !== 'bearer') {
    throw new Error(`${issuer} returned no Bearer access token.`);
  }

  const id = idTokenClaims(tokens.id_token);
  const audience = typeof id?.aud === 'string' ? [id.aud] : (id?.aud ?? []);
  if (
    !id ||
    id.iss !== issuer ||
    !audience.includes(clientId) ||
    ((audience.length > 1 || id.azp !== undefined) && id.azp !== clientId) ||
    !nonce ||
    id.nonce !== nonce ||
    id.exp * 1000 <= Date.now()
  ) {
    throw new Error(`${issuer} returned no valid ID token for this app.`);
  }

  const response = await fetch(userinfo, {
    headers: { authorization: `Bearer ${tokens.access_token}`, accept: 'application/json' },
    redirect: 'error',
    signal,
  });

  if (!response.ok) throw new Error(`${issuer} account lookup failed.`);
  const body: unknown = await response.json();
  const account = userinfoSchema.safeParse(body);
  const claim = account.data?.email_verified;
  const verified = String(claim) === 'true' || (trustEmail && claim === undefined);
  if (!account.success || !verified) {
    throw new Error(`${issuer} did not return a verified email address.`);
  }

  const { sub, email, name } = account.data;
  if (sub !== id.sub) throw new Error(`${issuer} userinfo names another person than its ID token.`);

  const fromUserinfo = claimSet.parse(body);
  const source = (claim: string) => (claim === 'groups' ? groupsClaim : claim);
  const named = (claim: string) =>
    source(claim) === claim
      ? `\`${claim}\` claim`
      : `\`${source(claim)}\` claim (read as \`${claim}\`)`;

  const sent = Object.fromEntries(
    claims.flatMap((claim) => {
      const from = [id.sent, fromUserinfo].find((set) => present(set, source(claim)));

      return from ? [[claim, from[source(claim)]]] : [];
    }),
  );

  const missing = claims.find((claim) => !Object.hasOwn(sent, claim));
  if (missing) {
    const pointers = claimSet.safeParse(id.sent._claim_names).data;
    const overage = pointers !== undefined && Object.hasOwn(pointers, source(missing));

    logger?.warn(
      { issuer, sub, claim: source(missing), overage },
      overage
        ? `[frogbot] ${label} sign-in refused for sub ${sub}: the \`${source(missing)}\` claim was too large for the token. Send only groups assigned to the application, or use app roles.`
        : `[frogbot] ${label} sign-in refused for sub ${sub}: add the \`${source(missing)}\` claim to the provider's ID token or userinfo for this app.`,
    );

    throw frogbotError('oauth.claims', {
      detail: overage
        ? `${label} sent too many \`${source(missing)}\` to fit in the token, so the sign-in was refused.`
        : `${label} sent no ${named(missing)}, so the sign-in was refused.`,
    });
  }

  if (claims.includes('groups') && !z.array(z.string()).safeParse(sent.groups).success) {
    logger?.warn(
      { issuer, sub, claim: source('groups') },
      `[frogbot] ${label} sign-in refused for sub ${sub}: make the provider send \`${source('groups')}\` as a list of group names.`,
    );

    throw frogbotError('oauth.claims', {
      detail: `${label} sent a ${named('groups')} that isn't a list of names, so the sign-in was refused.`,
    });
  }

  return {
    id: sub,
    label: name?.trim() || email,
    email,
    ...(claims.length ? { claims: sent } : {}),
  };
}

/**
 * Builds the sign-in method for a piece slug; `createOidc` and provider presets share it.
 * `groupsScope` lets a preset request the `groups` scope when `claims` lists `groups`.
 */
export function defineOidc({
  piece,
  issuer,
  oauth,
  slug,
  label,
  icon,
  trustEmail,
  claims: claimOption,
  groupsClaim: groupsClaimOption,
  scopes: scopeOption,
  groupsScope = false,
}: Omit<OidcOptions, 'label'> & { piece: string; label: string; groupsScope?: boolean }) {
  const claims = names('claims', claimOption);
  const groupsClaim = name('groupsClaim', groupsClaimOption);
  if (groupsClaim !== undefined && !claims.includes('groups')) {
    throw new Error('`groupsClaim` needs `claims` to list `groups`.');
  }

  const extra = names('scopes', scopeOption);
  const required = [
    ...new Set([
      ...Object.keys(oidcScopes),
      ...(groupsScope && claims.includes('groups') ? ['groups'] : []),
      ...extra,
    ]),
  ];

  const recipe = {
    issuer,
    tokenEndpointAuthMethod: 'client_secret_basic',
    pkce: true,
    scopes: {
      catalog: { ...oidcScopes, ...Object.fromEntries(required.map((scope) => [scope, scope])) },
      defaults: [],
      required,
    },
    account: ({ tokens, nonce, req }) =>
      oidcAccount({
        issuer,
        clientId: oauth.clientId,
        tokens,
        nonce,
        trustEmail,
        claims,
        groupsClaim,
        label,
        logger: {
          warn: (fields, message) =>
            req.frogbot.logger.warn({ requestId: requestIdFor(req), ...fields }, message),
        },
        signal: req.signal,
      }),
  } satisfies PieceOAuthRecipe<unknown, unknown, PieceOAuthAccount, string>;

  const create = definePiece({
    slug: piece,
    label,
    ...(icon ? { icon } : {}),
    auth: oidcAuth,
    client: ({ auth }: { auth: unknown }) => oidcAuth.parse(auth),
    oauth: recipe,
    actions: [],
  });

  return create({ oauth, ...(slug ? { slug } : {}) });
}

/** A "Continue with SSO" sign-in method for any OpenID Connect provider. */
export function createOidc({ label = 'SSO', ...options }: OidcOptions) {
  return defineOidc({ piece: 'oidc', label, ...options });
}

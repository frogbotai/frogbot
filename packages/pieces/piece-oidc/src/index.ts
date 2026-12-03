import {
  definePiece,
  discoverOidc,
  frogbotError,
  type OAuthTokens,
  type PieceOAuthAccount,
  type PieceOAuthRecipe,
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
   * Accept the provider's email when it sends no `email_verified` claim. An email marked
   * unverified is still refused. Only for a provider whose directory you control, where people
   * can't set an email they don't own.
   */
  trustEmail?: boolean;
  /**
   * Userinfo claims to pass to the collection's `beforeSignIn` hooks, such as `['groups']`.
   * `groups` also requests the `groups` scope. A sign-in whose userinfo lacks one is refused.
   */
  claims?: string[];
};

export const oidcScopes = {
  openid: 'openid',
  email: 'email',
  profile: 'profile',
  groups: 'groups',
} as const;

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

function idTokenClaims(idToken: unknown) {
  if (typeof idToken !== 'string') return undefined;
  const [, payload] = idToken.split('.');
  try {
    return idTokenSchema.parse(JSON.parse(Buffer.from(payload ?? '', 'base64url').toString()));
  } catch {
    return undefined;
  }
}

/**
 * Reads the signed-in person from the issuer's userinfo endpoint, after checking the token
 * response's ID token was issued by `issuer` to `clientId`, is unexpired, and names the same
 * person. The ID token came straight from the token endpoint over TLS, so its signature isn't
 * checked (OpenID Connect Core 3.1.3.7). Requested `claims` come from userinfo only.
 */
export async function oidcAccount({
  issuer,
  clientId,
  tokens,
  nonce,
  trustEmail = false,
  claims = [],
  label = issuer,
  signal,
}: {
  issuer: string;
  clientId: string;
  tokens: OAuthTokens;
  /** The `nonce` the sign-in sent; the ID token must carry it. */
  nonce: string | undefined;
  trustEmail?: boolean;
  /** Userinfo claims to return; a missing one refuses the sign-in. */
  claims?: readonly string[];
  /** The provider's name in the error for a missing claim. Defaults to `issuer`. */
  label?: string;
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

  const sent = z.record(z.string(), z.unknown()).parse(body);
  const missing = claims.find((claim) => !Object.hasOwn(sent, claim) || sent[claim] === null);
  if (missing) {
    throw frogbotError('oauth.account', {
      detail: `${label} sent no \`${missing}\` claim, so the sign-in was refused.`,
      hint: `Add the \`${missing}\` claim to the provider's userinfo for this app.`,
    });
  }

  return {
    id: sub,
    label: name?.trim() || email,
    email,
    ...(claims.length
      ? { claims: Object.fromEntries(claims.map((claim) => [claim, sent[claim]])) }
      : {}),
  };
}

/** Builds the sign-in method for a piece slug; `createOidc` and provider presets share it. */
export function defineOidc({
  piece,
  issuer,
  oauth,
  slug,
  label,
  trustEmail,
  claims = [],
}: Omit<OidcOptions, 'label'> & { piece: string; label: string }) {
  const required: (keyof typeof oidcScopes)[] = ['openid', 'email', 'profile'];
  if (claims.includes('groups')) required.push('groups');

  const recipe = {
    issuer,
    tokenEndpointAuthMethod: 'client_secret_basic',
    pkce: true,
    scopes: { catalog: oidcScopes, defaults: [], required },
    account: ({ tokens, nonce, req }) =>
      oidcAccount({
        issuer,
        clientId: oauth.clientId,
        tokens,
        nonce,
        trustEmail,
        claims,
        label,
        signal: req.signal,
      }),
  } satisfies PieceOAuthRecipe<unknown, unknown, PieceOAuthAccount, keyof typeof oidcScopes>;

  const create = definePiece({
    slug: piece,
    label,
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

import { defineOidc, type OidcOptions } from '@frogbotai/piece-oidc';

/** Options for Okta sign-in. */
export type OktaOptions = Omit<OidcOptions, 'issuer' | 'trustEmail' | 'label' | 'icon'> & {
  /**
   * The Okta authorization server's issuer: `https://acme.okta.com` for the org server, or
   * `https://acme.okta.com/oauth2/default` for a custom one. The org server gets the `groups`
   * scope when `claims` lists `groups`; a custom one doesn't (pass `scopes: ['groups']` if you
   * created one).
   */
  issuer: string;
  /** The button text after "Continue with". Defaults to `Okta`. */
  label?: string;
  /** The button's icon, a built-in icon name or a component path. Defaults to Okta's mark. */
  icon?: OidcOptions['icon'];
};

const isOrgServer = (issuer: string) =>
  URL.canParse(issuer) && !/\/oauth2(\/|$)/.test(new URL(issuer).pathname);

/**
 * A "Continue with Okta" sign-in method. Okta doesn't reliably send `email_verified`, so the
 * email from your Okta org's directory is trusted when the claim is missing. An email Okta marks
 * unverified is refused. On the org authorization server, `claims: ['groups']` also requests the
 * `groups` scope; a custom server has none, so its groups claim must be included in any scope.
 */
export function createOkta({
  label = 'Okta',
  icon = 'brand-okta',
  issuer,
  ...options
}: OktaOptions) {
  const trimmed = typeof issuer === 'string' ? issuer.replace(/\/+$/, '') : issuer;

  return defineOidc({
    piece: 'okta',
    label,
    icon,
    issuer: trimmed,
    trustEmail: true,
    groupsScope: typeof trimmed === 'string' && isOrgServer(trimmed),
    ...options,
  });
}

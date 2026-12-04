import { X509Certificate } from 'node:crypto';

/** Where the plugin reads a value from a verified assertion: the subject's `NameID`, or one attribute by name. */
export type SamlSource = { from: 'nameID' } | { attribute: string };

/** The identity provider's details, from its metadata or its app settings page. */
export type SamlIdentityProvider = {
  /** The IdP's entity ID, which must equal the assertion's `Issuer`. */
  entityId: string;
  /** The IdP's single sign-on URL for the HTTP-Redirect binding. https, or http on localhost. */
  ssoUrl: string;
  /** PEM signing certificates. Any one verifies, so a rollover is add new, switch, remove old. */
  certificates: string[];
};

/** Options for one `saml()` instance. */
export type SamlPluginOptions = {
  /** The auth collection people sign in to. */
  collection: string;
  /** URL-safe name for this IdP, unique on the collection: `/api/<collection>/saml/<slug>`. */
  slug: string;
  /** The button text after "Continue with". */
  label: string;
  idp: SamlIdentityProvider;
  /** Where the email is. Required, never guessed. */
  email: SamlSource;
  /** Where the IdP's stable user ID is. When set, the first sign-in links it to the user and later sign-ins must match it. */
  subject?: SamlSource;
};

const fail = (message: string): never => {
  throw new Error(`[plugin-saml] ${message}`);
};

const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Whether `url` is https, or http on a loopback host. */
export function isSecureURL(url: URL): boolean {
  return (
    url.protocol === 'https:' ||
    (url.protocol === 'http:' &&
      (localHosts.has(url.hostname) || url.hostname.endsWith('.localhost')))
  );
}

function checkSource(name: string, source: unknown): void {
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    fail(`\`${name}\` must be { from: 'nameID' } or { attribute: '<name>' }.`);
  }

  const keys = Object.keys(source as object);
  const value = source as Record<string, unknown>;
  const nameID = keys.length === 1 && value.from === 'nameID';
  const attribute =
    keys.length === 1 && typeof value.attribute === 'string' && value.attribute.trim() !== '';

  if (!nameID && !attribute) {
    fail(`\`${name}\` must be { from: 'nameID' } or { attribute: '<name>' }.`);
  }
}

function checkURL(name: string, value: unknown): void {
  let url: URL | undefined;

  try {
    url = new URL(String(value));
  } catch {
    fail(`\`${name}\` must be a URL.`);
  }

  if (!url || !isSecureURL(url) || url.username || url.password || url.hash) {
    fail(
      `\`${name}\` must be an https URL (http only on localhost), with no credentials or fragment.`,
    );
  }
}

/** Throws a `[plugin-saml]` error for any option a sign-in could go wrong on. */
export function validateOptions(options: SamlPluginOptions): void {
  if (!options || typeof options !== 'object') fail('Options are required.');
  if (typeof options.collection !== 'string' || !options.collection) {
    fail('`collection` is required.');
  }

  if (typeof options.slug !== 'string' || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(options.slug)) {
    fail('`slug` must be lowercase letters, digits and dashes, e.g. `okta`.');
  }

  if (typeof options.label !== 'string' || !options.label.trim()) fail('`label` is required.');

  const idp = options.idp as Partial<SamlIdentityProvider> | undefined;
  if (!idp || typeof idp !== 'object') fail('`idp` is required.');
  if (typeof idp?.entityId !== 'string' || !idp.entityId.trim()) {
    fail('`idp.entityId` is required.');
  }

  checkURL('idp.ssoUrl', idp?.ssoUrl);

  if (!Array.isArray(idp?.certificates) || !idp.certificates.length) {
    fail('`idp.certificates` must list at least one PEM certificate.');
  }

  for (const pem of idp?.certificates ?? []) {
    try {
      if (typeof pem !== 'string' || !pem.includes('-----BEGIN CERTIFICATE-----')) {
        throw new Error();
      }

      new X509Certificate(pem);
    } catch {
      fail('`idp.certificates` must hold PEM certificates (-----BEGIN CERTIFICATE-----).');
    }
  }

  if (options.email === undefined) {
    fail("`email` is required: { from: 'nameID' } or { attribute: 'email' }.");
  }

  checkSource('email', options.email);
  if (options.subject !== undefined) checkSource('subject', options.subject);
}

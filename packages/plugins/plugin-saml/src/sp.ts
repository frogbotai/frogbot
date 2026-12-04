import { type CacheProvider, SAML, ValidateInResponseTo } from '@node-saml/node-saml';

import { checkAssertion, CLOCK_SKEW, type SamlIdentity } from './assertion.js';
import { samlError } from './errors.js';
import { FLOW_TTL, type SamlURLs } from './flow.js';
import type { SamlPluginOptions } from './options.js';

/**
 * node-saml configured for one instance and request, exactly as the plan fixes it: signed
 * assertions required, `InResponseTo` always checked and consumed, assertions recorded against
 * replay on KV, and only the configured certificates trusted (no KeyInfo reader).
 */
export function serviceProvider({
  cacheProvider,
  urls,
  options,
  requestId,
}: {
  cacheProvider: CacheProvider;
  urls: SamlURLs;
  options: SamlPluginOptions;
  requestId?: string;
}): SAML {
  return new SAML({
    issuer: urls.entityId,
    callbackUrl: urls.acs,
    entryPoint: options.idp.ssoUrl,
    idpCert: options.idp.certificates,
    idpIssuer: options.idp.entityId,
    audience: urls.entityId,
    wantAssertionsSigned: true,
    wantAuthnResponseSigned: false,
    validateInResponseTo: ValidateInResponseTo.always,
    rejectReplayedAssertions: true,
    requestIdExpirationPeriodMs: FLOW_TTL,
    acceptedClockSkewMs: CLOCK_SKEW,
    cacheProvider,
    identifierFormat: null,
    disableRequestedAuthnContext: true,
    signatureAlgorithm: 'sha256',
    digestAlgorithm: 'http://www.w3.org/2001/04/xmlenc#sha256',
    ...(requestId && { generateUniqueId: () => requestId }),
  });
}

/**
 * Verifies a posted `SAMLResponse` that answers `requestId`: node-saml checks the signature,
 * `InResponseTo`, audience, issuer and replay, then FrogBot's own checks run on the assertion it
 * verified. Every failure is `saml.response`, or the identity error that names the missing value.
 */
export async function verifyResponse({
  saml,
  samlResponse,
  urls,
  options,
  requestId,
}: {
  saml: SAML;
  samlResponse: string;
  urls: SamlURLs;
  options: SamlPluginOptions;
  requestId: string;
}): Promise<SamlIdentity> {
  const { profile } = await saml
    .validatePostResponseAsync({ SAMLResponse: samlResponse })
    .catch(() => {
      throw samlError('saml.response');
    });

  const xml = profile?.getAssertionXml?.();
  if (!xml) throw samlError('saml.response');

  return checkAssertion({
    xml,
    issuer: options.idp.entityId,
    audience: urls.entityId,
    acs: urls.acs,
    requestId,
    email: options.email,
    subject: options.subject,
  });
}

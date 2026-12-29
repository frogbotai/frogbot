import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { SignedXml } from 'xml-crypto';

export type TestKey = { privateKey: string; certificate: string };

/** A fresh RSA key and self-signed certificate, made with the system's openssl. */
export function createTestKey(name = 'Test IdP'): TestKey {
  const dir = mkdtempSync(join(tmpdir(), 'saml-key-'));

  try {
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '2',
        '-subj',
        `/CN=${name}`,
        '-keyout',
        join(dir, 'key.pem'),
        '-out',
        join(dir, 'cert.pem'),
      ],
      { stdio: 'ignore' },
    );

    return {
      privateKey: readFileSync(join(dir, 'key.pem'), 'utf8'),
      certificate: readFileSync(join(dir, 'cert.pem'), 'utf8'),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export const IDP_ENTITY_ID = 'https://idp.test/entity';

export const SHA256 = {
  signature: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256',
  digest: 'http://www.w3.org/2001/04/xmlenc#sha256',
};

export const SHA1 = {
  signature: 'http://www.w3.org/2000/09/xmldsig#rsa-sha1',
  digest: 'http://www.w3.org/2000/09/xmldsig#sha1',
};

const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** What the test IdP puts in an assertion. Every field has a valid default. */
export type AssertionSpec = {
  id?: string;
  issuer?: string;
  audience?: string;
  recipient?: string;
  inResponseTo?: string | null;
  nameID?: string;
  nameIDXml?: string;
  method?: string;
  now?: number;
  notBefore?: number;
  notOnOrAfter?: number;
  conditions?: boolean;
  attributes?: Record<string, string | string[]>;
};

/** The assertion XML the test IdP would sign. */
export function assertionXml(
  spec: AssertionSpec & { recipient: string; audience: string },
): string {
  const now = spec.now ?? Date.now();
  const id = spec.id ?? `_a${randomUUID().replaceAll('-', '')}`;
  const until = iso(spec.notOnOrAfter ?? now + 300_000);
  const from = iso(spec.notBefore ?? now - 60_000);
  const inResponseTo =
    spec.inResponseTo === null ? '' : ` InResponseTo="${spec.inResponseTo ?? ''}"`;

  const attributes = Object.entries(spec.attributes ?? {})
    .map(
      ([name, value]) =>
        `<saml:Attribute Name="${name}">${(Array.isArray(value) ? value : [value])
          .map((item) => `<saml:AttributeValue>${item}</saml:AttributeValue>`)
          .join('')}</saml:Attribute>`,
    )
    .join('');

  return [
    `<saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="${id}" Version="2.0" IssueInstant="${iso(now)}">`,
    `<saml:Issuer>${spec.issuer ?? IDP_ENTITY_ID}</saml:Issuer>`,
    '<saml:Subject>',
    spec.nameIDXml ??
      `<saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">${spec.nameID ?? 'ada@example.com'}</saml:NameID>`,
    `<saml:SubjectConfirmation Method="${spec.method ?? 'urn:oasis:names:tc:SAML:2.0:cm:bearer'}">`,
    `<saml:SubjectConfirmationData NotOnOrAfter="${until}" Recipient="${spec.recipient}"${inResponseTo}/>`,
    '</saml:SubjectConfirmation>',
    '</saml:Subject>',
    spec.conditions === false
      ? ''
      : `<saml:Conditions NotBefore="${from}" NotOnOrAfter="${until}"><saml:AudienceRestriction><saml:Audience>${spec.audience}</saml:Audience></saml:AudienceRestriction></saml:Conditions>`,
    `<saml:AuthnStatement AuthnInstant="${iso(now)}" SessionIndex="${id}"><saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement>`,
    attributes ? `<saml:AttributeStatement>${attributes}</saml:AttributeStatement>` : '',
    '</saml:Assertion>',
  ].join('');
}

/** Signs the element named `element` (its `ID` attribute is the reference), placing the signature after its `Issuer`. */
export function sign(
  xml: string,
  key: TestKey,
  {
    element = 'Assertion',
    algorithms = SHA256,
  }: { element?: string; algorithms?: typeof SHA256 } = {},
): string {
  const signer = new SignedXml({ privateKey: key.privateKey, publicCert: key.certificate });

  signer.addReference({
    xpath: `/*[local-name(.)='${element}']`,
    digestAlgorithm: algorithms.digest,
    transforms: [
      'http://www.w3.org/2000/09/xmldsig#enveloped-signature',
      'http://www.w3.org/2001/10/xml-exc-c14n#',
    ],
  });

  signer.canonicalizationAlgorithm = 'http://www.w3.org/2001/10/xml-exc-c14n#';
  signer.signatureAlgorithm = algorithms.signature;

  signer.computeSignature(xml, {
    location: {
      reference: `/*[local-name(.)='${element}']/*[local-name(.)='Issuer']`,
      action: 'after',
    },
  });

  return signer.getSignedXml();
}

/** A `samlp:Response` around `body` (assertions or anything else). */
export function responseXml({
  body,
  inResponseTo,
  destination,
  issuer = IDP_ENTITY_ID,
  id = `_r${randomUUID().replaceAll('-', '')}`,
}: {
  body: string;
  inResponseTo?: string | null;
  destination?: string | null;
  issuer?: string;
  id?: string;
}): string {
  return [
    `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" ID="${id}" Version="2.0" IssueInstant="${iso(Date.now())}"`,
    destination ? ` Destination="${destination}"` : '',
    inResponseTo ? ` InResponseTo="${inResponseTo}"` : '',
    '>',
    `<saml:Issuer xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion">${issuer}</saml:Issuer>`,
    '<samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>',
    body,
    '</samlp:Response>',
  ].join('');
}

export const encode = (xml: string) => Buffer.from(xml, 'utf8').toString('base64');

/** A signed response to `requestId` for the SP at `acs`/`audience`: the valid baseline every attack changes. */
export function signedResponse({
  key,
  acs,
  audience,
  requestId,
  assertion = {},
  response = {},
}: {
  key: TestKey;
  acs: string;
  audience: string;
  requestId: string;
  assertion?: AssertionSpec;
  response?: { destination?: string | null; inResponseTo?: string | null };
}): string {
  const signed = sign(
    assertionXml({ recipient: acs, audience, inResponseTo: requestId, ...assertion }),
    key,
  );

  return responseXml({
    body: signed,
    destination: response.destination === undefined ? acs : response.destination,
    inResponseTo: response.inResponseTo === undefined ? requestId : response.inResponseTo,
  });
}

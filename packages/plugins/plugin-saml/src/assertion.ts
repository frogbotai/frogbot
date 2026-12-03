import { DOMParser } from '@xmldom/xmldom';

import { samlError } from './errors.js';
import type { SamlSource } from './options.js';

const PROTOCOL = 'urn:oasis:names:tc:SAML:2.0:protocol';

const ASSERTION = 'urn:oasis:names:tc:SAML:2.0:assertion';

const BEARER = 'urn:oasis:names:tc:SAML:2.0:cm:bearer';

/** Allowed clock difference between FrogBot and the IdP. */
export const CLOCK_SKEW = 120_000;

type XmlElement = ReturnType<DOMParser['parseFromString']>['documentElement'];

const refuse = (): never => {
  throw samlError('saml.response');
};

function parse(xml: string): XmlElement {
  const fail = () => refuse();
  const root = new DOMParser({
    errorHandler: { warning: () => {}, error: fail, fatalError: fail },
  }).parseFromString(xml, 'text/xml').documentElement;

  return root ?? refuse();
}

const children = (parent: XmlElement, ns: string, name: string): XmlElement[] =>
  Array.from(parent.childNodes).filter(
    (node): node is XmlElement =>
      node.nodeType === 1 &&
      (node as XmlElement).namespaceURI === ns &&
      (node as XmlElement).localName === name,
  );

function only(parent: XmlElement, ns: string, name: string): XmlElement {
  const found = children(parent, ns, name);
  if (found.length !== 1) refuse();

  return found[0];
}

function time(value: string | null): number | undefined {
  if (!value) return undefined;

  const ms = Date.parse(value);
  if (Number.isNaN(ms) || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(value)) refuse();

  return ms;
}

/**
 * Checks the decoded response before node-saml reads it: no DOCTYPE, no SHA-1 algorithm (read
 * after entity decoding, so `sha&#49;` counts), exactly one
 * plaintext assertion and it a direct child of the `Response`, and `Destination`, when present,
 * the ACS URL. Returns the unverified `InResponseTo`, which only routes the response: it is
 * checked again on the signed data.
 */
export function precheckResponse(xml: string, acs: string): { inResponseTo: string | null } {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) refuse();

  const root = parse(xml);
  if (root.namespaceURI !== PROTOCOL || root.localName !== 'Response') refuse();

  const document = root.ownerDocument;
  const algorithms = Array.from(document.getElementsByTagName('*')).map(
    (element) => element.getAttribute('Algorithm') ?? '',
  );

  if (algorithms.some((algorithm) => /sha1$/i.test(algorithm.trim()))) refuse();
  if (document.getElementsByTagNameNS(ASSERTION, 'EncryptedAssertion').length) {
    throw samlError('saml.encrypted-assertion');
  }

  const assertions = document.getElementsByTagNameNS(ASSERTION, 'Assertion');
  if (assertions.length !== 1 || assertions[0].parentNode !== root) refuse();

  const destination = root.getAttribute('Destination');
  if (root.hasAttribute('Destination') && destination !== acs) refuse();

  return { inResponseTo: root.getAttribute('InResponseTo') || null };
}

function readSource(assertion: XmlElement, source: SamlSource): string | undefined {
  const values =
    'from' in source
      ? children(only(assertion, ASSERTION, 'Subject'), ASSERTION, 'NameID')
      : children(assertion, ASSERTION, 'AttributeStatement')
          .flatMap((statement) => children(statement, ASSERTION, 'Attribute'))
          .filter((attribute) => attribute.getAttribute('Name') === source.attribute)
          .flatMap((attribute) => children(attribute, ASSERTION, 'AttributeValue'));

  if (values.length !== 1) return undefined;

  const value = values[0].textContent?.trim();

  return value ? value : undefined;
}

/** The identity a verified assertion vouches for. */
export type SamlIdentity = { email: string; subject?: string };

/**
 * FrogBot's own checks on the assertion node-saml verified, read from those verified bytes only:
 * `Issuer`, `Audience`, a timely bearer `SubjectConfirmation` for this ACS and request, and the
 * `Conditions` window. node-saml 5 checks some of these and only warns on others; each has a test.
 */
export function checkAssertion({
  xml,
  issuer,
  audience,
  acs,
  requestId,
  email,
  subject,
  now = Date.now(),
}: {
  xml: string;
  issuer: string;
  audience: string;
  acs: string;
  requestId: string;
  email: SamlSource;
  subject?: SamlSource;
  now?: number;
}): SamlIdentity {
  const assertion = parse(xml);
  if (assertion.namespaceURI !== ASSERTION || assertion.localName !== 'Assertion') refuse();
  if (only(assertion, ASSERTION, 'Issuer').textContent?.trim() !== issuer) refuse();

  const conditions = only(assertion, ASSERTION, 'Conditions');
  const notBefore = time(conditions.getAttribute('NotBefore'));
  const notOnOrAfter = time(conditions.getAttribute('NotOnOrAfter'));
  const restrictions = children(conditions, ASSERTION, 'AudienceRestriction');

  if (
    (notBefore !== undefined && notBefore > now + CLOCK_SKEW) ||
    (notOnOrAfter !== undefined && notOnOrAfter <= now - CLOCK_SKEW) ||
    !restrictions.length ||
    !restrictions.every((restriction) =>
      children(restriction, ASSERTION, 'Audience').some(
        (value) => value.textContent?.trim() === audience,
      ),
    )
  ) {
    refuse();
  }

  const confirmations = children(
    only(assertion, ASSERTION, 'Subject'),
    ASSERTION,
    'SubjectConfirmation',
  );

  const confirmed = confirmations.some((confirmation) => {
    if (confirmation.getAttribute('Method') !== BEARER) return false;

    const data = children(confirmation, ASSERTION, 'SubjectConfirmationData');
    if (data.length !== 1) return false;

    const until = time(data[0].getAttribute('NotOnOrAfter'));
    const from = time(data[0].getAttribute('NotBefore'));

    return (
      data[0].getAttribute('Recipient') === acs &&
      data[0].getAttribute('InResponseTo') === requestId &&
      until !== undefined &&
      until > now - CLOCK_SKEW &&
      (from === undefined || from <= now + CLOCK_SKEW)
    );
  });

  if (!confirmed) refuse();

  const address = readSource(assertion, email);
  if (!address) throw samlError('saml.email');
  if (!subject) return { email: address };

  const id = readSource(assertion, subject);
  if (!id) throw samlError('saml.subject');

  return { email: address, subject: id };
}

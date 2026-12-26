import { randomBytes } from 'node:crypto';

import type { KVStoreValue } from 'payload';
import { beforeAll, describe, expect, it } from 'vitest';

import { precheckResponse } from '../../../packages/plugins/plugin-saml/src/assertion.js';
import { kvCacheProvider, type SamlURLs } from '../../../packages/plugins/plugin-saml/src/flow.js';
import type { SamlPluginOptions } from '../../../packages/plugins/plugin-saml/src/options.js';
import { serviceProvider, verifyResponse } from '../../../packages/plugins/plugin-saml/src/sp.js';
import {
  assertionXml,
  createTestKey,
  encode,
  IDP_ENTITY_ID,
  responseXml,
  SHA1,
  sign,
  signedResponse,
  type TestKey,
} from '../../plugin-saml/idp.js';

const origin = 'https://app.test';
const base = '/api/users/saml/okta';
const urls: SamlURLs = {
  origin,
  base,
  entityId: `${origin}${base}/metadata`,
  acs: `${origin}${base}/acs`,
  finish: `${origin}${base}/finish`,
  start: `${origin}${base}`,
  secure: true,
  cookiePrefix: 'frogbot',
  adminRoute: '/admin',
  isAdminCollection: true,
};

let key: TestKey;
let next: TestKey;
let stranger: TestKey;

beforeAll(() => {
  key = createTestKey('Current');
  next = createTestKey('Next');
  stranger = createTestKey('Stranger');
});

const optionsWith = (overrides: Partial<SamlPluginOptions> = {}): SamlPluginOptions => ({
  collection: 'users',
  slug: 'okta',
  label: 'Okta',
  idp: { entityId: IDP_ENTITY_ID, ssoUrl: 'https://idp.test/sso', certificates: [key.certificate] },
  email: { from: 'nameID' },
  ...overrides,
});

function memoryKV() {
  const store = new Map<string, KVStoreValue>();

  return {
    get: <T extends KVStoreValue>(k: string) =>
      Promise.resolve((store.get(k) as T | undefined) ?? null),
    set: (k: string, value: KVStoreValue) => {
      store.set(k, value);

      return Promise.resolve();
    },
    delete: (k: string) => {
      store.delete(k);

      return Promise.resolve();
    },
    setIfAbsent: (k: string, value: KVStoreValue) => {
      if (store.has(k)) return Promise.resolve(false);

      store.set(k, value);

      return Promise.resolve(true);
    },
  };
}

type Pending = {
  requestId: string;
  accept: (xml: string) => Promise<unknown>;
  renew: () => Promise<void>;
};

async function pending(options = optionsWith()): Promise<Pending> {
  const requestId = `_${randomBytes(32).toString('base64url')}`;
  const cacheProvider = kvCacheProvider(memoryKV(), 'users:okta');
  const renew = async () => {
    await cacheProvider.saveAsync(requestId, new Date().toISOString());
  };

  await renew();

  return {
    requestId,
    renew,
    accept: async (xml) => {
      const { inResponseTo } = precheckResponse(xml, urls.acs);
      if (!inResponseTo) return 'restart';

      return verifyResponse({
        saml: serviceProvider({ cacheProvider, urls, options }),
        samlResponse: encode(xml),
        urls,
        options,
        requestId,
      });
    },
  };
}

const baseline = (flow: Pending, overrides: Partial<Parameters<typeof signedResponse>[0]> = {}) =>
  signedResponse({
    key,
    acs: urls.acs,
    audience: urls.entityId,
    requestId: flow.requestId,
    ...overrides,
  });

const refused = { code: 'saml.response' };

describe('SAML response: signature', () => {
  it('accepts a response whose assertion is signed by a configured certificate', async () => {
    const flow = await pending();

    await expect(flow.accept(baseline(flow))).resolves.toEqual({ email: 'ada@example.com' });
  });

  it('refuses a signed assertion changed after signing', async () => {
    const flow = await pending();
    const xml = baseline(flow).replace('ada@example.com', 'eve@example.com');

    await expect(flow.accept(xml)).rejects.toMatchObject(refused);
  });

  it('refuses an unsigned assertion', async () => {
    const flow = await pending();
    const xml = responseXml({
      body: assertionXml({
        recipient: urls.acs,
        audience: urls.entityId,
        inResponseTo: flow.requestId,
      }),
      destination: urls.acs,
      inResponseTo: flow.requestId,
    });

    await expect(flow.accept(xml)).rejects.toMatchObject(refused);
  });

  it('refuses a signed Response around an unsigned assertion', async () => {
    const flow = await pending();
    const xml = sign(
      responseXml({
        body: assertionXml({
          recipient: urls.acs,
          audience: urls.entityId,
          inResponseTo: flow.requestId,
        }),
        destination: urls.acs,
        inResponseTo: flow.requestId,
      }),
      key,
      { element: 'Response' },
    );

    await expect(flow.accept(xml)).rejects.toMatchObject(refused);
  });

  it('accepts a signed Response around a signed assertion', async () => {
    const flow = await pending();
    const xml = sign(baseline(flow), key, { element: 'Response' });

    await expect(flow.accept(xml)).resolves.toEqual({ email: 'ada@example.com' });
  });

  it('refuses a signature by a certificate that is not configured', async () => {
    const flow = await pending();

    await expect(flow.accept(baseline(flow, { key: stranger }))).rejects.toMatchObject(refused);
  });

  it('accepts either certificate during a rollover', async () => {
    const options = optionsWith({
      idp: {
        entityId: IDP_ENTITY_ID,
        ssoUrl: 'https://idp.test/sso',
        certificates: [key.certificate, next.certificate],
      },
    });

    const old = await pending(options);
    const fresh = await pending(options);

    await expect(old.accept(baseline(old))).resolves.toEqual({ email: 'ada@example.com' });
    await expect(fresh.accept(baseline(fresh, { key: next }))).resolves.toEqual({
      email: 'ada@example.com',
    });
  });

  it('refuses SHA-1 signatures and digests', async () => {
    const flow = await pending();
    const signed = sign(
      assertionXml({ recipient: urls.acs, audience: urls.entityId, inResponseTo: flow.requestId }),
      key,
      { algorithms: SHA1 },
    );

    const xml = responseXml({ body: signed, destination: urls.acs, inResponseTo: flow.requestId });

    await expect(flow.accept(xml)).rejects.toMatchObject(refused);
  });

  it('refuses SHA-1 written with a character reference', async () => {
    const flow = await pending();
    const signed = sign(
      assertionXml({ recipient: urls.acs, audience: urls.entityId, inResponseTo: flow.requestId }),
      key,
      { algorithms: SHA1 },
    ).replace(/sha1"/g, 'sha&#49;"');

    const xml = responseXml({ body: signed, destination: urls.acs, inResponseTo: flow.requestId });

    expect(xml).not.toMatch(/sha1"/);
    await expect(flow.accept(xml)).rejects.toMatchObject(refused);
  });

  it('refuses a forged digest hidden behind a comment', async () => {
    const flow = await pending();
    const xml = baseline(flow)
      .replace('ada@example.com', 'eve@example.com')
      .replace(/<DigestValue>([^<]+)<\/DigestValue>/, '<DigestValue><!--forged-->$1</DigestValue>');

    await expect(flow.accept(xml)).rejects.toMatchObject(refused);
  });

  it('refuses a signature with two SignedInfo elements', async () => {
    const flow = await pending();
    const xml = baseline(flow).replace(/(<SignedInfo>[\s\S]*?<\/SignedInfo>)/, '$1$1');

    await expect(flow.accept(xml)).rejects.toMatchObject(refused);
  });
});

describe('SAML response: wrapping and structure', () => {
  const forged = (flow: Pending, inner = '') =>
    assertionXml({
      recipient: urls.acs,
      audience: urls.entityId,
      inResponseTo: flow.requestId,
      nameID: 'eve@example.com',
    }).replace('</saml:Subject>', `</saml:Subject>${inner}`);

  const genuine = (flow: Pending) =>
    sign(
      assertionXml({ recipient: urls.acs, audience: urls.entityId, inResponseTo: flow.requestId }),
      key,
    );

  it('refuses two assertions', async () => {
    const flow = await pending();
    const xml = responseXml({
      body: `${genuine(flow)}${genuine(flow)}`,
      destination: urls.acs,
      inResponseTo: flow.requestId,
    });

    await expect(flow.accept(xml)).rejects.toMatchObject(refused);
  });

  it('refuses a forged assertion beside the genuine one', async () => {
    const flow = await pending();
    const xml = responseXml({
      body: `${forged(flow)}${genuine(flow)}`,
      destination: urls.acs,
      inResponseTo: flow.requestId,
    });

    await expect(flow.accept(xml)).rejects.toMatchObject(refused);
  });

  it('refuses the signed assertion moved inside a forged wrapper', async () => {
    const flow = await pending();
    const xml = responseXml({
      body: forged(flow, genuine(flow)),
      destination: urls.acs,
      inResponseTo: flow.requestId,
    });

    await expect(flow.accept(xml)).rejects.toMatchObject(refused);
  });

  it('refuses the genuine assertion hidden in Extensions', async () => {
    const flow = await pending();
    const xml = responseXml({
      body: `<samlp:Extensions>${genuine(flow)}</samlp:Extensions>${forged(flow)}`,
      destination: urls.acs,
      inResponseTo: flow.requestId,
    });

    await expect(flow.accept(xml)).rejects.toMatchObject(refused);
  });

  it('refuses a DOCTYPE', async () => {
    const flow = await pending();

    await expect(flow.accept(`<!DOCTYPE samlp:Response>${baseline(flow)}`)).rejects.toMatchObject(
      refused,
    );
  });

  it('refuses entity expansion (billion laughs)', async () => {
    const flow = await pending();
    const bomb =
      '<!DOCTYPE r [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;">]>';

    await expect(
      flow.accept(`${bomb}${baseline(flow).replace('ada@example.com', '&c;')}`),
    ).rejects.toMatchObject(refused);
  });

  it('refuses an external entity reference', async () => {
    const flow = await pending();
    const xxe = '<!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]>';

    await expect(
      flow.accept(`${xxe}${baseline(flow).replace('ada@example.com', '&x;')}`),
    ).rejects.toMatchObject(refused);
  });

  it('refuses bytes that are not XML', async () => {
    const flow = await pending();

    await expect(flow.accept(Buffer.from('AAAA', 'base64').toString('utf8'))).rejects.toMatchObject(
      refused,
    );
  });

  it('refuses several root elements', async () => {
    const flow = await pending();

    await expect(flow.accept(`${baseline(flow)}<samlp:Response/>`)).rejects.toMatchObject(refused);
  });

  it('refuses an encrypted assertion with its own error', async () => {
    const flow = await pending();
    const xml = responseXml({
      body: '<saml:EncryptedAssertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion"><xenc:EncryptedData xmlns:xenc="http://www.w3.org/2001/04/xmlenc#"/></saml:EncryptedAssertion>',
      destination: urls.acs,
      inResponseTo: flow.requestId,
    });

    await expect(flow.accept(xml)).rejects.toMatchObject({ code: 'saml.encrypted-assertion' });
  });

  it('uses the whole NameID when a comment splits it', async () => {
    const flow = await pending();
    const xml = baseline(flow, {
      assertion: {
        nameIDXml:
          '<saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">ada@example.com<!---->.evil.test</saml:NameID>',
      },
    });

    await expect(flow.accept(xml)).resolves.toEqual({ email: 'ada@example.com.evil.test' });
  });
});

describe('SAML response: conditions', () => {
  const now = Date.now();

  it('refuses an expired assertion', async () => {
    const flow = await pending();
    const xml = baseline(flow, {
      assertion: { now: now - 600_000, notBefore: now - 600_000, notOnOrAfter: now - 180_000 },
    });

    await expect(flow.accept(xml)).rejects.toMatchObject(refused);
  });

  it('accepts an assertion that expired within the 120 s clock skew', async () => {
    const flow = await pending();
    const xml = baseline(flow, { assertion: { now: now - 300_000, notOnOrAfter: now - 60_000 } });

    await expect(flow.accept(xml)).resolves.toEqual({ email: 'ada@example.com' });
  });

  it('refuses an assertion that is not yet valid', async () => {
    const flow = await pending();
    const xml = baseline(flow, {
      assertion: { notBefore: now + 300_000, notOnOrAfter: now + 600_000 },
    });

    await expect(flow.accept(xml)).rejects.toMatchObject(refused);
  });

  it('refuses an assertion with no Conditions', async () => {
    const flow = await pending();

    await expect(
      flow.accept(baseline(flow, { assertion: { conditions: false } })),
    ).rejects.toMatchObject(refused);
  });

  it('refuses the wrong Issuer', async () => {
    const flow = await pending();

    await expect(
      flow.accept(baseline(flow, { assertion: { issuer: 'https://other-idp.test' } })),
    ).rejects.toMatchObject(refused);
  });

  it('refuses the wrong Audience', async () => {
    const flow = await pending();

    await expect(
      flow.accept(baseline(flow, { assertion: { audience: 'https://other-sp.test/metadata' } })),
    ).rejects.toMatchObject(refused);
  });

  it('refuses the wrong Recipient', async () => {
    const flow = await pending();

    await expect(
      flow.accept(baseline(flow, { assertion: { recipient: 'https://other-sp.test/acs' } })),
    ).rejects.toMatchObject(refused);
  });

  it('refuses the wrong Destination', async () => {
    const flow = await pending();

    await expect(
      flow.accept(baseline(flow, { response: { destination: 'https://other-sp.test/acs' } })),
    ).rejects.toMatchObject(refused);
  });

  it('accepts a response with no Destination', async () => {
    const flow = await pending();

    await expect(flow.accept(baseline(flow, { response: { destination: null } }))).resolves.toEqual(
      {
        email: 'ada@example.com',
      },
    );
  });

  it('refuses a subject confirmation that is not bearer', async () => {
    const flow = await pending();
    const xml = baseline(flow, {
      assertion: { method: 'urn:oasis:names:tc:SAML:2.0:cm:holder-of-key' },
    });

    await expect(flow.accept(xml)).rejects.toMatchObject(refused);
  });
});

describe('SAML response: request binding and replay', () => {
  it('refuses an InResponseTo with no pending request', async () => {
    const flow = await pending();
    const other = `_${randomBytes(32).toString('base64url')}`;
    const xml = signedResponse({ key, acs: urls.acs, audience: urls.entityId, requestId: other });

    await expect(flow.accept(xml)).rejects.toMatchObject(refused);
  });

  it('refuses an assertion that answers another request than the Response says', async () => {
    const flow = await pending();
    const xml = baseline(flow, {
      assertion: { inResponseTo: `_${randomBytes(32).toString('base64url')}` },
    });

    await expect(flow.accept(xml)).rejects.toMatchObject(refused);
  });

  it('refuses a replayed assertion even for a renewed request', async () => {
    const flow = await pending();
    const xml = baseline(flow);

    await expect(flow.accept(xml)).resolves.toEqual({ email: 'ada@example.com' });

    await flow.renew();

    await expect(flow.accept(xml)).rejects.toMatchObject(refused);
  });

  it('accepts only one of two identical responses posted at once', async () => {
    const flow = await pending();
    const xml = baseline(flow);
    const results = await Promise.allSettled([flow.accept(xml), flow.accept(xml)]);

    expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('restarts an unsolicited response instead of reading it', async () => {
    const flow = await pending();
    const xml = baseline(flow, {
      response: { inResponseTo: null },
      assertion: { inResponseTo: null },
    });

    await expect(flow.accept(xml)).resolves.toBe('restart');
  });
});

describe('SAML response: identity', () => {
  it('reads the email from a named attribute', async () => {
    const flow = await pending(optionsWith({ email: { attribute: 'email' } }));
    const xml = baseline(flow, {
      assertion: { nameID: 'opaque-1', attributes: { email: 'ada@example.com' } },
    });

    await expect(flow.accept(xml)).resolves.toEqual({ email: 'ada@example.com' });
  });

  it.each([
    ['missing', {}],
    ['empty', { email: ' ' }],
    ['multi-valued', { email: ['ada@example.com', 'eve@example.com'] }],
  ])('refuses a %s email attribute', async (_, attributes) => {
    const flow = await pending(optionsWith({ email: { attribute: 'email' } }));

    await expect(flow.accept(baseline(flow, { assertion: { attributes } }))).rejects.toMatchObject({
      code: 'saml.email',
    });
  });

  it('reads the subject from its own source', async () => {
    const flow = await pending(optionsWith({ subject: { attribute: 'uid' } }));
    const xml = baseline(flow, { assertion: { attributes: { uid: '00u1' } } });

    await expect(flow.accept(xml)).resolves.toEqual({ email: 'ada@example.com', subject: '00u1' });
  });

  it('refuses a missing subject', async () => {
    const flow = await pending(optionsWith({ subject: { attribute: 'uid' } }));

    await expect(flow.accept(baseline(flow))).rejects.toMatchObject({ code: 'saml.subject' });
  });
});

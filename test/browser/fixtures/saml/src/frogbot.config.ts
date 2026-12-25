import { linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { samlPlugin } from '@frogbotai/plugin-saml';
import { buildConfig, type Endpoint } from 'frogbot';

import {
  createTestKey,
  encode,
  IDP_ENTITY_ID,
  signedResponse,
  type TestKey,
} from '../../../../plugin-saml/idp';
import { idp } from '../shared';

const port = process.env.PORT || 3000;

const idpOrigin = `http://127.0.0.1:${port}`;

function idpKey(): TestKey {
  const dir = path.join(process.cwd(), '.idp');
  const file = path.join(dir, `${new Date().toISOString().slice(0, 10)}.json`);

  try {
    return JSON.parse(readFileSync(file, 'utf8')) as TestKey;
  } catch {
    mkdirSync(dir, { recursive: true });

    const draft = `${file}.${process.pid}`;

    writeFileSync(draft, JSON.stringify(createTestKey('Browser IdP')));

    try {
      linkSync(draft, file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    } finally {
      rmSync(draft, { force: true });
    }

    return JSON.parse(readFileSync(file, 'utf8')) as TestKey;
  }
}

const key = idpKey();

const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );

const page = (title: string, body: string) =>
  new Response(
    `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body><h1>${title}</h1>${body}</body></html>`,
    { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } },
  );

const hidden = (fields: Record<string, string>) =>
  Object.entries(fields)
    .map(([name, value]) => `<input type="hidden" name="${name}" value="${escape(value)}">`)
    .join('');

const onIdPSite = (req: Parameters<Endpoint['handler']>[0]) =>
  req.headers.get('host') === new URL(idpOrigin).host;

const idpEndpoints: Endpoint[] = [
  {
    path: '/browser-idp/sso',
    method: 'get',
    handler: (req) => {
      if (!onIdPSite(req)) return new Response('Use the IdP origin', { status: 421 });

      const params = new URL(req.url!).searchParams;

      return page(
        'Test IdP sign-in',
        `<form method="post" action="${idpOrigin}/api/browser-idp/sign">${hidden({
          SAMLRequest: params.get('SAMLRequest') ?? '',
          RelayState: params.get('RelayState') ?? '',
        })}<label>Email <input name="email" type="email" required></label><button type="submit">Sign in</button></form>`,
      );
    },
  },
  {
    path: '/browser-idp/sign',
    method: 'post',
    handler: async (req) => {
      if (!onIdPSite(req)) return new Response('Use the IdP origin', { status: 421 });

      const form = new URLSearchParams(await req.text!());
      const request = inflateRawSync(Buffer.from(form.get('SAMLRequest') ?? '', 'base64')).toString(
        'utf8',
      );

      const field = (pattern: RegExp) => pattern.exec(request)?.[1] ?? '';
      const acs = field(/AssertionConsumerServiceURL="([^"]+)"/);
      const xml = signedResponse({
        key,
        acs,
        audience: field(/<saml:Issuer[^>]*>([^<]+)<\/saml:Issuer>/),
        requestId: field(/\bID="([^"]+)"/),
        assertion: { issuer: IDP_ENTITY_ID, nameID: form.get('email') ?? '' },
      });

      return page(
        'Test IdP: back to the app',
        `<form method="post" action="${escape(acs)}">${hidden({
          SAMLResponse: encode(xml),
          RelayState: form.get('RelayState') ?? '',
        })}<button type="submit">Continue to the app</button></form>`,
      );
    },
  },
];

export default buildConfig({
  secret: process.env.FROGBOT_SECRET || 'browser-saml-secret',
  serverURL: `http://localhost:${port}`,
  db: sqliteAdapter({ client: { url: process.env.DATABASE_URL || 'file:./frogbot.db' } }),
  typescript: { autoGenerate: false },
  admin: { avatar: 'default', importMap: { autoGenerate: false } },
  plugins: [
    samlPlugin({
      collection: 'users',
      slug: idp.slug,
      label: idp.label,
      idp: {
        entityId: IDP_ENTITY_ID,
        ssoUrl: `${idpOrigin}/api/browser-idp/sso`,
        certificates: [key.certificate],
      },
      email: { from: 'nameID' },
    }),
  ],
  collections: [
    {
      slug: 'users',
      auth: { disableLocalStrategy: { enableFields: true } },
      fields: [],
    },
  ],
  endpoints: idpEndpoints,
});

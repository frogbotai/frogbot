import type { CollectionConfig, FrogBotConfig } from 'frogbot';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  samlPlugin,
  type SamlPluginOptions,
} from '../../../packages/plugins/plugin-saml/src/index.js';
import { createTestKey, IDP_ENTITY_ID } from '../../plugin-saml/idp.js';

let certificate = '';

beforeAll(() => {
  certificate = createTestKey().certificate;
});

const users: CollectionConfig = { slug: 'users', auth: true, fields: [] };

const options = (overrides: Partial<SamlPluginOptions> = {}): SamlPluginOptions => ({
  collection: 'users',
  slug: 'okta',
  label: 'Okta',
  idp: { entityId: IDP_ENTITY_ID, ssoUrl: 'https://idp.test/sso', certificates: [certificate] },
  email: { from: 'nameID' },
  ...overrides,
});

function withoutEmail(): SamlPluginOptions {
  const { email: _email, ...rest } = options();

  return rest as SamlPluginOptions;
}

const configWith = (overrides: Partial<FrogBotConfig> = {}): FrogBotConfig =>
  ({ serverURL: 'https://app.test', collections: [users], ...overrides }) as FrogBotConfig;

const run = async (plugin: SamlPluginOptions, config = configWith()) => samlPlugin(plugin)(config);

describe('samlPlugin() config validation', () => {
  it('adds the endpoints, the sign-in mark and the admin button', async () => {
    const config = await run(options({ subject: { from: 'nameID' } }));
    const collection = config.collections.find(({ slug }) => slug === 'users')!;

    expect(collection.endpoints).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ method: 'get', path: '/saml/okta' }),
        expect.objectContaining({ method: 'post', path: '/saml/okta/acs' }),
        expect.objectContaining({ method: 'get', path: '/saml/okta/finish' }),
        expect.objectContaining({ method: 'get', path: '/saml/okta/metadata' }),
      ]),
    );

    expect(collection.custom).toMatchObject({
      frogbot: { signInCollection: true },
      'plugin-saml': [{ slug: 'okta', label: 'Okta' }],
    });

    expect(collection.fields.map((field) => ('name' in field ? field.name : ''))).toContain(
      'samlSubjects',
    );
    expect(config.admin?.components?.afterLogin).toEqual([
      '@frogbotai/plugin-saml/rsc#SamlSignInButtons',
    ]);
  });

  it('adds no subjects field without `subject`', async () => {
    const config = await run(options());

    expect(config.collections[0].fields).toEqual([]);
  });

  it('takes two instances with different slugs, with one button component', async () => {
    const first = await run(options());
    const config = await run(options({ slug: 'entra', label: 'Entra' }), first);

    expect(config.collections[0].custom?.['plugin-saml']).toEqual([
      { slug: 'okta', label: 'Okta' },
      { slug: 'entra', label: 'Entra' },
    ]);

    expect(config.admin?.components?.afterLogin).toHaveLength(1);
  });

  it.each<[string, () => Promise<unknown>, RegExp]>([
    ['no serverURL', () => run(options(), configWith({ serverURL: undefined })), /serverURL/],
    [
      'an http serverURL',
      () => run(options(), configWith({ serverURL: 'http://app.test' })),
      /serverURL/,
    ],
    [
      'a missing collection',
      () => run(options({ collection: 'people' })),
      /Auth collection 'people'/,
    ],
    [
      'a collection without auth',
      () => run(options(), configWith({ collections: [{ slug: 'users', fields: [] }] })),
      /Auth collection 'users'/,
    ],
    [
      'no entity ID',
      () => run(options({ idp: { ...options().idp, entityId: '' } })),
      /idp.entityId/,
    ],
    [
      'an http SSO URL',
      () => run(options({ idp: { ...options().idp, ssoUrl: 'http://idp.test/sso' } })),
      /idp.ssoUrl/,
    ],
    [
      'a malformed SSO URL',
      () => run(options({ idp: { ...options().idp, ssoUrl: 'not a url' } })),
      /idp.ssoUrl/,
    ],
    [
      'no certificates',
      () => run(options({ idp: { ...options().idp, certificates: [] } })),
      /idp.certificates/,
    ],
    [
      'a malformed certificate',
      () =>
        run(
          options({
            idp: {
              ...options().idp,
              certificates: ['-----BEGIN CERTIFICATE-----\nnope\n-----END CERTIFICATE-----'],
            },
          }),
        ),
      /idp.certificates/,
    ],
    ['no email source', () => run(withoutEmail()), /`email` must be/],
    [
      'a guessed email source',
      () => run(options({ email: {} as SamlPluginOptions['email'] })),
      /`email` must be/,
    ],
    [
      'a malformed subject source',
      () => run(options({ subject: { attribute: '' } })),
      /`subject` must be/,
    ],
    ['an unsafe slug', () => run(options({ slug: '../okta' })), /slug/],
    [
      'disableLocalStrategy without enableFields',
      () =>
        run(
          options(),
          configWith({
            collections: [{ slug: 'users', auth: { disableLocalStrategy: true }, fields: [] }],
          }),
        ),
      /enableFields/,
    ],
  ])('throws on %s', async (_, build, message) => {
    await expect(build()).rejects.toThrow(message);
  });

  it('throws on two instances with one slug', async () => {
    const first = await run(options());

    await expect(run(options({ label: 'Okta again' }), first)).rejects.toThrow(
      /Two instances use slug 'okta'/,
    );
  });

  it('throws when the slug is one of the collection auth.signIn slugs', async () => {
    const google = { slug: 'okta' } as NonNullable<
      Extract<CollectionConfig['auth'], object>['signIn']
    >[number];

    await expect(
      run(
        options(),
        configWith({ collections: [{ slug: 'users', auth: { signIn: [google] }, fields: [] }] }),
      ),
    ).rejects.toThrow(/'okta' is already a sign-in slug/);
  });

  it('throws when the collection defines its own samlSubjects field', async () => {
    const own: CollectionConfig = {
      slug: 'users',
      auth: true,
      fields: [
        {
          name: 'samlSubjects',
          type: 'array',
          fields: [
            { name: 'provider', type: 'text' },
            { name: 'subject', type: 'text' },
          ],
        },
      ],
    };

    await expect(
      run(options({ subject: { from: 'nameID' } }), configWith({ collections: [own] })),
    ).rejects.toThrow(/samlSubjects/);
  });

  it.each<[string, CollectionConfig['fields'][number]]>([
    ['a row', { type: 'row', fields: [{ name: 'samlSubjects', type: 'json' }] }],
    [
      'a collapsible',
      { type: 'collapsible', label: 'SSO', fields: [{ name: 'samlSubjects', type: 'json' }] },
    ],
    [
      'an unnamed tab',
      { type: 'tabs', tabs: [{ label: 'SSO', fields: [{ name: 'samlSubjects', type: 'json' }] }] },
    ],
    [
      'an unnamed group',
      { type: 'group', label: 'SSO', fields: [{ name: 'samlSubjects', type: 'json' }] },
    ],
    [
      'a tab named samlSubjects',
      { type: 'tabs', tabs: [{ name: 'samlSubjects', fields: [{ name: 'id', type: 'text' }] }] },
    ],
  ])('throws when the collection nests its own samlSubjects field in %s', async (_, field) => {
    await expect(
      run(options(), configWith({ collections: [{ slug: 'users', auth: true, fields: [field] }] })),
    ).rejects.toThrow(/samlSubjects/);
  });

  it('keeps its own samlSubjects field when another plugin copies the fields', async () => {
    const first = await run(options({ subject: { from: 'nameID' } }));
    const copied = {
      ...first,
      collections: first.collections.map((collection) => ({
        ...collection,
        fields: collection.fields.map((field) => ({ ...field })),
      })),
    };

    const config = await run(
      options({ slug: 'entra', label: 'Entra', subject: { attribute: 'uid' } }),
      copied,
    );

    expect(config.collections[0].fields).toHaveLength(1);
  });

  it('keeps one samlSubjects field across two instances that pin', async () => {
    const first = await run(options({ subject: { from: 'nameID' } }));
    const config = await run(
      options({ slug: 'entra', label: 'Entra', subject: { attribute: 'uid' } }),
      first,
    );

    expect(config.collections[0].fields).toHaveLength(1);
  });

  it('allows an http SSO URL and serverURL on localhost', async () => {
    await expect(
      run(
        options({ idp: { ...options().idp, ssoUrl: 'http://localhost:4000/sso' } }),
        configWith({ serverURL: 'http://localhost:3000' }),
      ),
    ).resolves.toBeDefined();
  });
});
